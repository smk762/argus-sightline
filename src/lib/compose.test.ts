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

/** Each `volumes:` or `env_file:` item in `yaml` (comments dropped) as its text, deeper lines joined on. */
function mountItems(yaml: string): { key: string; text: string }[] {
  const lines = settings(yaml).split("\n");
  const items: { key: string; text: string }[] = [];
  lines.forEach((line, i) => {
    const m = /^(\s*)(volumes|env_file):\s*(.*)$/.exec(line);
    if (!m || m[1].length === 0) return; // the top-level `volumes:` declares named volumes, not mounts
    const at = m[1].length;
    if (m[3].trim()) {
      items.push({ key: m[2], text: m[3].trim() }); // `env_file: x` or `volumes: [a:b]`
      return;
    }
    for (const l of lines.slice(i + 1)) {
      if (l.trim() === "") continue;
      if (indent(l) <= at) break;
      if (l.trimStart().startsWith("- ")) items.push({ key: m[2], text: l.trim().slice(2) });
      else if (items.length) items[items.length - 1].text += `\n${l.trim()}`;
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
    const m = /^(secrets|configs|volumes):\s*(.*)$/.exec(line);
    if (!m) return;
    const rest = lines.slice(i + 1);
    const end = rest.findIndex((l) => l.trim() !== "" && indent(l) === 0);
    const text = [m[2], ...(end < 0 ? rest : rest.slice(0, end))].join("\n");
    const key = m[1] === "volumes" ? "device" : "file";
    const re = new RegExp(`(?:^|[\\s{,])${key}:\\s*("[^"]*"|'[^']*'|(?:\\$\\{[^}]*\\}|[^,}\\s])+)`, "g");
    for (const [, v] of text.matchAll(re)) sources.push(v.trim().replace(/^["']|["']$/g, ""));
  });
  return sources;
}

/** A value with each `${VAR:-default}` (or `${VAR-default}`) replaced by its default; null if a variable has none. */
function withDefaults(value: string): string | null {
  if (/\$\{\w+\}|\$\w/.test(value.replace(/\$\{\w+:?-[^}]*\}/g, ""))) return null;
  return value.replace(/\$\{\w+:?-([^}]*)\}/g, "$1");
}

/** The host side of a mount item: its `source`, the part before the first `:` of a short form, or an env_file path. */
function hostSide(key: string, text: string): string | null {
  const unquote = (v: string) => v.trim().replace(/^["']|["']$/g, "");
  const source = /(?:^|[\s{,])(?:source|path):\s*("[^"]*"|'[^']*'|(?:\$\{[^}]*\}|[^,}\s])+)/.exec(text);
  if (source) return unquote(source[1]);
  if (key === "env_file" || !/^\S+:\s/.test(text)) {
    // A short form `src:dst[:mode]`; a `${VAR:-a:b}` default can hold a colon, so split outside ${…}.
    const plain = unquote(text);
    const parts = plain.split(/:(?![^{]*\})/);
    return key === "env_file" ? plain : parts.length > 1 ? parts[0] : null; // one part: an anonymous volume
  }
  return null;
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

/** Every reason the compose text `yaml` gives a container more than its data, or joins it to a suite group. */
function grants(yaml: string): string[] {
  const problems: string[] = [];
  for (const { key, text } of mountItems(yaml)) {
    const host = hostSide(key, text);
    const why = host === null ? null : outsideCheckout(host);
    if (why) problems.push(why);
  }
  for (const source of declaredSources(yaml)) {
    const why = outsideCheckout(source);
    if (why) problems.push(why);
  }
  const text = settings(yaml);
  if (/\/etc\/argus/.test(text)) problems.push("names /etc/argus");
  if (/^\s*group_add:/m.test(text)) problems.push("adds a group");
  for (const [, user] of text.matchAll(/^\s*user:\s*(.*)$/gm)) {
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
    ];
    for (const yaml of bad) expect(grants(yaml), yaml).not.toEqual([]);
    const ok = [
      svc("    volumes:\n      - ./data/in:/data/in:ro\n      - jobs:/data/jobs\n      - /tmp/cache\n"),
      svc('    user: "${UID:-1000}:${GID:-1000}"\n    ports:\n      - 127.0.0.1:8120:8120\n'),
      svc("    volumes:\n      - jobs:/data/jobs\n    secrets: [token]\n") +
        "volumes:\n  jobs:\n  cache: {driver_opts: {type: none, o: bind, device: ./data/cache}}\n" +
        "secrets:\n  token:\n    file: ./data/token\n  other:\n    environment: TOKEN\n",
    ];
    for (const yaml of ok) expect(grants(yaml), yaml).toEqual([]);
  });
});
