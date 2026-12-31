/**
 * What the stack's compose files give the containers. Survey runs steps for anyone who can reach it (no
 * authentication), so it gets the data it works on and nothing else: no suite settings file, whose credentials
 * belong to other services (argus-cortex ADR-0009 says how to mount it, once survey reads a setting from it).
 *
 * No YAML parser is a dependency (ADR 0013), so mounts are read from lines: every item under a `volumes:` key, in the
 * short form (`- src:dst`) or the long form (block or `{flow}`), every `env_file`, and the host paths top-level
 * declarations read (a secret's or config's `file:`, a named volume's `driver_opts` `device:`). A source is judged by
 * the path it resolves to with no variable set, its `${VAR:-default}`; a variable with no default is refused, since
 * nothing here can say where it points. What an operator's .env sets instead is theirs to answer for.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join, normalize, sep } from "node:path";
import { describe, expect, it } from "vitest";

const root = join(__dirname, "..", "..");
const composeFiles = readdirSync(root).filter((f) => /^(docker-)?compose(\.[\w-]+)?\.ya?ml$/.test(f));
/** A compose file's lines with comments dropped, so a note about the suite file doesn't count as mounting it. */
const settings = (yaml: string): string =>
  yaml
    .split("\n")
    .map((line) => line.replace(/(^|\s)#.*$/, ""))
    .join("\n");
const indent = (line: string): number => line.length - line.trimStart().length;

/** Split a YAML flow list `[a, b]` on top-level commas; a value that is not a list stays one item. */
function flowItems(text: string): string[] {
  const t = text.trim();
  if (!(t.startsWith("[") && t.endsWith("]"))) return [t];
  const inner = t.slice(1, -1).trim();
  if (!inner) return [];
  const items: string[] = [];
  let cur = "";
  let depth = 0;
  let quote: string | null = null;
  for (let i = 0; i < inner.length; i++) {
    const c = inner[i];
    if (quote) {
      cur += c;
      if (c === quote && inner[i - 1] !== "\\") quote = null;
      continue;
    }
    if (c === '"' || c === "'") {
      quote = c;
      cur += c;
      continue;
    }
    if (c === "{" || c === "[") depth++;
    else if (c === "}" || c === "]") depth--;
    if (c === "," && depth === 0) {
      items.push(cur.trim());
      cur = "";
      continue;
    }
    cur += c;
  }
  if (cur.trim()) items.push(cur.trim());
  return items;
}

/** Split a short-form mount on colons that sit outside `${...}`. A `}` later in the value is not a brace. */
function splitOutsideInterp(text: string): string[] {
  const parts: string[] = [];
  let cur = "";
  let depth = 0;
  for (const c of text) {
    if (c === "{") depth++;
    else if (c === "}" && depth > 0) depth--;
    if (c === ":" && depth === 0) {
      parts.push(cur);
      cur = "";
      continue;
    }
    cur += c;
  }
  parts.push(cur);
  return parts;
}

/** Each `volumes:` or `env_file:` item in `yaml` (comments dropped) as its text, deeper lines joined on. */
function mountItems(yaml: string): { key: string; text: string }[] {
  const lines = settings(yaml).split("\n");
  const items: { key: string; text: string }[] = [];
  lines.forEach((line, i) => {
    const m = /^(\s*)["']?(volumes|env_file)["']?\s*:\s*(.*)$/.exec(line);
    if (!m || m[1].length === 0) return; // the top-level `volumes:` declares named volumes, not mounts
    const at = m[1].length;
    if (m[3].trim()) {
      // Audit pack-argus-sightline-75ad607c99: `volumes: [./data/in:/data/in]` kept the brackets, so the host
      // side was `[./data/in` and a legitimate mount looked outside the checkout.
      for (const item of flowItems(m[3])) items.push({ key: m[2], text: item });
      return;
    }
    let open = false;
    for (const l of lines.slice(i + 1)) {
      if (l.trim() === "") continue;
      const trimmed = l.trimStart();
      // YAML allows `-` alone on the line, with the mapping on the following lines.
      const dashOnly = trimmed === "-";
      const item = dashOnly || trimmed.startsWith("- ");
      // YAML lets a sequence sit at the same indent as its key (`volumes:` then `- src:dst`).
      if (indent(l) < at || (indent(l) === at && !item)) break;
      if (item) {
        items.push({ key: m[2], text: dashOnly ? "" : trimmed.slice(2) });
        open = true;
      } else if (open) items[items.length - 1].text += `\n${l.trim()}`;
      else items.push({ key: m[2], text: l.trim() }); // content the scan could not turn into an item: fail closed later
    }
  });
  return items;
}

/**
 * Each host path a top-level declaration in `yaml` (comments dropped) reads: a `secrets:` or `configs:` entry's
 * `file:`, and a `volumes:` entry's `driver_opts` `device:`, which binds a host path to a named volume. Block or flow.
 */
function declaredSources(yaml: string): string[] {
  const lines = settings(yaml).split("\n");
  const sources: string[] = [];
  lines.forEach((line, i) => {
    const m = /^["']?(secrets|configs|volumes)["']?\s*:\s*(.*)$/.exec(line);
    if (!m) return;
    const rest = lines.slice(i + 1);
    const end = rest.findIndex((l) => l.trim() !== "" && indent(l) === 0);
    const text = [m[2], ...(end < 0 ? rest : rest.slice(0, end))].join("\n");
    const key = m[1] === "volumes" ? "device" : "file";
    const re = new RegExp(`(?:^|[\\s{,])["']?${key}["']?\\s*:\\s*("[^"]*"|'[^']*'|(?:\\$\\{[^}]*\\}|[^,}\\s])+)`, "g");
    for (const [, v] of text.matchAll(re)) sources.push(v.trim().replace(/^["']|["']$/g, ""));
  });
  return sources;
}

/** A value with each `${VAR:-default}` (or `${VAR-default}`) replaced by its default; null if a variable has none. */
function withDefaults(value: string): string | null {
  // Only `:-` / `-` with a default that holds no nested `$`. `:?`, `:+`, `?`, `+` and a leftover `$` are refused.
  const stripped = value.replace(/\$\{\w+:?-[^}$]*\}/g, "");
  if (stripped.includes("$")) return null;
  const resolved = value.replace(/\$\{\w+:?-([^}]*)\}/g, "$1");
  return resolved.includes("$") ? null : resolved;
}

/** The host side of a mount item: its `source`, the part before the first `:` of a short form, or an env_file path. */
function hostSide(key: string, text: string): string | null {
  const unquote = (v: string) => v.trim().replace(/^["']|["']$/g, "");
  const source = /(?:^|[\s{,])["']?(?:source|path)["']?\s*:\s*("[^"]*"|'[^']*'|(?:\$\{[^}]*\}|[^,}\s])+)/.exec(text);
  if (source) return unquote(source[1]);
  const longForm = /(?:^|[\s{,])["']?(?:type|source|path|target)["']?\s*:/.test(text);
  if (longForm) return null; // long form with no parsed source: grants() records it
  if (key === "env_file" || !/^\S+\s*:\s/.test(text)) {
    // A short form `src:dst[:mode]`; a `${VAR:-a:b}` default can hold a colon, so split outside ${…}.
    const plain = unquote(text);
    const parts = splitOutsideInterp(plain);
    return key === "env_file" ? plain : parts.length > 1 ? parts[0] : null; // one part: an anonymous volume
  }
  return null;
}

/** Whether `text` is a long-form mount (`type`/`source`/`target`) rather than a short `src:dst` or anonymous volume. */
function longFormMount(text: string): boolean {
  return /(?:^|[\s{,])["']?(?:type|source|path|target)["']?\s*:/.test(text);
}

/** Why the host side `host` of a mount gives a container more than this checkout's data, or null when it doesn't. */
function outsideCheckout(host: string): string | null {
  const resolved = withDefaults(host);
  if (resolved === null) return `${host} is set by a variable with no default`;
  if (/^[\w][\w.-]*$/.test(resolved)) return null; // a named volume
  if (!resolved.startsWith("./") && !resolved.startsWith("../") && resolved !== ".") return `${host} is outside the checkout`;
  const path = normalize(resolved);
  if (path === ".." || path.startsWith(`..${sep}`)) return `${host} is outside the checkout`;
  return null;
}

/** Whether `line` opens a YAML flow collection that it doesn't close. */
function unclosedFlow(line: string): boolean {
  const flow = /^\s*(?:-\s+)?(?:["']?[\w.-]+["']?:\s+)?([[{].*)$/.exec(line)?.[1] ?? "";
  let depth = 0;
  for (const c of flow.replace(/"(?:\\.|[^"\\])*"|'[^']*'/g, "")) depth += "[{".includes(c) ? 1 : "]}".includes(c) ? -1 : 0;
  return depth !== 0;
}

/**
 * YAML the line scan can't follow, which is refused rather than read. An anchor, alias or merge key brings content in
 * from elsewhere in the file; a flow collection over several lines, or a mount key inside one, is never seen as a key.
 */
function unreadable(text: string): string[] {
  const problems: string[] = [];
  if (/(?:^|[\s[{,])[&*][\w-]/m.test(text) || /(?:^|[\s{,])<<\s*:/m.test(text)) problems.push("uses a YAML anchor, alias or merge key");
  if (/^\s*[[{]/m.test(text) || text.split("\n").some(unclosedFlow)) problems.push("spreads a flow collection over lines");
  if (/[[{,]\s*["']?(?:volumes|env_file|user|group_add)["']?\s*:/.test(text)) problems.push("sets a mount or user key in a flow mapping");
  return problems;
}

/** Every reason the compose text `yaml` gives a container more than its data, or joins it to a suite group. */
function grants(yaml: string): string[] {
  const problems: string[] = [];
  for (const { key, text } of mountItems(yaml)) {
    const host = hostSide(key, text);
    if (host === null) {
      // A long-form item whose source the scan missed, or leftover block content, is refused rather than ignored.
      if (longFormMount(text) || (text.trim() !== "" && splitOutsideInterp(text.replace(/^["']|["']$/g, "")).length === 1 && /:/.test(text)))
        problems.push(`unparsed mount ${text.trim() || key}`);
      continue;
    }
    const why = outsideCheckout(host);
    if (why) problems.push(why);
  }
  for (const source of declaredSources(yaml)) {
    const why = outsideCheckout(source);
    if (why) problems.push(why);
  }
  const text = settings(yaml);
  problems.push(...unreadable(text));
  if (/\/etc\/argus/.test(text)) problems.push("names /etc/argus");
  if (/^\s*["']?group_add["']?\s*:/m.test(text)) problems.push("adds a group");
  // Audit pack-argus-sightline-827c10f6da: include, extends and volumes_from pull in files or mounts this check doesn't read.
  if (/^["']?include["']?\s*:/m.test(text)) problems.push("includes another compose file");
  if (/(?:^|[\s{,])["']?extends["']?\s*:/m.test(text)) problems.push("extends another service");
  if (/(?:^|[\s{,])["']?volumes_from["']?\s*:/m.test(text)) problems.push("mounts volumes_from another container");
  for (const [, user] of text.matchAll(/^\s*["']?user["']?\s*:\s*(.*)$/gm)) {
    const group = user.trim().replace(/^["']|["']$/g, "").split(/:(?![^{]*\})/)[1];
    if (group !== undefined && !/^\$\{GID(:-\d+)?\}$/.test(group)) problems.push(`runs as group ${group}`);
  }
  return problems;
}

describe("compose files", () => {
  // Audit packs pack-argus-sightline-512f83b7ec and pack-argus-sightline-8892933569.
  it("mount no suite settings directory and join no suite group", () => {
    expect(composeFiles).toContain("compose.yaml");
    for (const f of composeFiles) expect(grants(readFileSync(join(root, f), "utf8")), f).toEqual([]);
  });

  it("find every mount compose.yaml makes", () => {
    const hosts = mountItems(readFileSync(join(root, "compose.yaml"), "utf8")).map(({ key, text }) => hostSide(key, text));
    expect(hosts).toEqual(["${SURVEY_IN_HOST:-./data/in}", "${SURVEY_JOBS_HOST:-./data/jobs}", "${SURVEY_IN_HOST:-./data/in}"]);
  });

  // Audit pack-argus-sightline-e14aa0eea0: only the literal /etc/argus counted, so another path to the settings passed.
  it("refuse the settings file however it is mounted", () => {
    const svc = (body: string) => `services:\n  survey:\n    image: x\n${body}`;
    const bad = [
      svc("    volumes:\n      - ../suite:/suite:ro\n"),
      svc("    volumes:\n      - ${ARGUS_DIR}:/settings:ro\n"),
      svc("    volumes:\n      - ${ARGUS_DIR:-/srv/argus}:/settings:ro\n"),
      svc("    volumes:\n      - type: bind\n        source: ./data/../../argus\n        target: /x\n"),
      svc('    volumes:\n      - {type: bind, source: "/home/me/.config", target: /cfg}\n'),
      svc("    env_file: ../argus/suite.env\n"),
      svc("    env_file:\n      - path: /srv/suite.env\n"),
      svc('    user: "1000:8120"\n'),
      svc("    group_add: [argus]\n"),
      // Audit pack-argus-sightline-426dde6b89: a top-level secret or config reads a host file into the container.
      svc("    secrets: [suite]\n") + "secrets:\n  suite:\n    file: ../argus/suite.env\n",
      svc("    configs: [suite]\n") + "configs:\n  suite: {file: '/home/me/.config/argus/suite.env'}\n",
      // Audit pack-argus-sightline-66e6a6f092: a named volume whose driver_opts bind a host directory.
      svc("    volumes:\n      - jobs:/data/jobs\n") +
        "volumes:\n  jobs:\n    driver_opts:\n      type: none\n      o: bind\n      device: /srv/argus\n",
      svc("    volumes:\n      - jobs:/data/jobs\n") + "volumes:\n  jobs: {driver_opts: {type: none, o: bind, device: ../argus}}\n",
      // Audit packs pack-argus-sightline-238d90a474 and pack-argus-sightline-50a4db0179: a sequence at the key's indent.
      svc("    volumes:\n    - ../suite:/suite:ro\n"),
      svc("    env_file:\n    - ../argus/suite.env\n"),
      // Audit packs pack-argus-sightline-18ccb18f7d and pack-argus-sightline-4974c96a99: operators other than `:-` / `-`.
      svc("    volumes:\n      - ./${SETTINGS_DIR:?required}:/settings\n"),
      svc("    volumes:\n      - ./${SUITE_DIR:+../argus}:/settings\n"),
      svc("    volumes:\n      - ./${A:-${B}}:/settings\n"),
      // Audit pack-argus-sightline-827c10f6da: include, extends and volumes_from pull in uninspected files or mounts.
      "include: [../argus/compose.yaml]\n" + svc(""),
      "include:\n  - path: ./other.yaml\n" + svc(""),
      svc("    extends:\n      file: ../x.yaml\n      service: base\n"),
      svc("    extends: {file: ../x.yaml, service: base}\n"),
      svc("    volumes_from: [other]\n"),
      svc("    volumes_from:\n      - other\n"),
      // Audit pack-argus-sightline-75ad607c99: the same flow list form can still name a path outside the checkout.
      svc("    volumes: [../suite:/suite:ro]\n"),
      // Audit pack-argus-sightline-d1153f3f62: an alias or merge key brought a mount in from outside the scanned lines.
      "x-mounts: &m\n  - ../suite:/suite:ro\n" + svc("    volumes: *m\n"),
      "x-mounts: &m ['../suite:/suite']\n" + svc("    volumes:\n      - *m\n"),
      "x-base: &base\n  image: x\n" + svc("    <<: *base\n"),
      // Audit pack-argus-sightline-1eb651570d: a flow list over lines, and a service written as a flow mapping.
      svc("    volumes: [\n      ../suite:/suite:ro\n    ]\n"),
      svc("    volumes:\n      [../suite:/suite:ro]\n"),
      svc("    env_file: [\n      ../argus/suite.env]\n"),
      "services:\n  survey: {image: x, volumes: [../suite:/s]}\n",
      "services:\n  survey: {image: x,\n    volumes: [../suite:/s]}\n",
      "services: {survey: {image: x, env_file: ../argus/suite.env}}\n",
      svc('    "volumes":\n      - ../suite:/suite:ro\n'),
      // Audit pack-argus-sightline-810763363d: YAML treats `volumes :` as the same key.
      svc("    volumes :\n      - ../suite:/suite:ro\n"),
      svc("    env_file : ../argus/suite.env\n"),
      // Audit pack-argus-sightline-ee94fe43fe: a dash alone on the line, mapping on the next.
      svc("    volumes:\n      -\n        source: ../suite\n        target: /suite\n"),
      // Audit pack-argus-sightline-d8f3a8f1f6: quoted long-form keys.
      svc('    volumes:\n      - type: bind\n        "source": ../suite\n        target: /suite\n'),
      svc("    volumes:\n      - jobs:/data/jobs\n") +
        'volumes:\n  jobs:\n    driver_opts:\n      type: none\n      o: bind\n      "device": /srv/argus\n',
      svc("    secrets: [suite]\n") + 'secrets:\n  suite:\n    "file": ../argus/suite.env\n',
      // Audit pack-argus-sightline-0b4d8925ae: a `}` after the separator hid the host path.
      svc("    volumes:\n      - ../suite:/settings}\n"),
      svc("    volumes:\n      - /etc/passwd:/data:ro}\n"),
      // Audit pack-argus-sightline-89aebe22f4: quoted include, extends, volumes_from, group_add.
      '"include": [../argus/compose.yaml]\n' + svc(""),
      svc('    "extends":\n      file: ../x.yaml\n      service: base\n'),
      svc('    "volumes_from": [other]\n'),
      svc('    "group_add": [argus]\n'),
      svc("    extends : {file: ../x.yaml, service: base}\n"),
      // Audit pack-argus-sightline-7a0469c6f7: quoted top-level secrets/configs/volumes keys bypassed declaredSources.
      svc("    secrets: [suite]\n") + '"secrets":\n  suite:\n    file: ../argus/suite.env\n',
      svc("    configs: [suite]\n") + "'configs':\n  suite:\n    file: ../argus/suite.env\n",
      svc("    volumes:\n      - jobs:/data/jobs\n") +
        "'volumes':\n  jobs:\n    driver_opts:\n      type: none\n      o: bind\n      device: /srv/argus\n",
    ];
    for (const yaml of bad) expect(grants(yaml), yaml).not.toEqual([]);
    const ok = [
      svc("    volumes:\n      - ./data/in:/data/in:ro\n      - jobs:/data/jobs\n      - /tmp/cache\n"),
      // Audit pack-argus-sightline-75ad607c99: a flow-style list of short-form mounts inside the checkout.
      svc("    volumes: [./data/in:/data/in, ./data/jobs:/data/jobs]\n"),
      svc('    user: "${UID:-1000}:${GID:-1000}"\n    ports:\n      - 127.0.0.1:8120:8120\n'),
      svc("    volumes:\n      - jobs:/data/jobs\n    secrets: [token]\n") +
        "volumes:\n  jobs:\n  cache: {driver_opts: {type: none, o: bind, device: ./data/cache}}\n" +
        "secrets:\n  token:\n    file: ./data/token\n  other:\n    environment: TOKEN\n",
    ];
    for (const yaml of ok) expect(grants(yaml), yaml).toEqual([]);
  });
});
