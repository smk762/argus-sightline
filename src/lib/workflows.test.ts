/**
 * The GitHub configuration under .github/: every workflow loads, runs with a read-only token unless a job asks for
 * more, and runs other people's actions only at a commit SHA; Dependabot waits a while before proposing a release.
 *
 * No YAML parser is a dependency (ADR 0013), so the shape check reads lines. Outside a block scalar, every line is
 * blank, a comment, a `key:` entry or a `- ` item. That catches the mistake a hand merge makes, a key that lost its
 * colon. GitHub then can't load the file and runs none of its jobs. It is not a full YAML check.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const root = join(__dirname, "..", "..");
const read = (path: string): string => readFileSync(join(root, path), "utf8");
const workflows = readdirSync(join(root, ".github", "workflows"))
  .filter((f) => /\.ya?ml$/.test(f))
  .map((f) => `.github/workflows/${f}`);

const indent = (line: string): number => line.length - line.trimStart().length;
const KEY = /^(- +)*("[^"]*"|'[^']*'|[^\s#"'\-][^:#]*?|-[^\s:#][^:#]*?):(\s|$)/;
const BLOCK_SCALAR = /(:|^-)\s+[|>][+-]?\d*\s*(#.*)?$/;

/** Lines (1-based, with their text) that are neither blank, a comment, a mapping entry nor a sequence item. */
function strayLines(yaml: string): string[] {
  const stray: string[] = [];
  let block: number | null = null; // the indent of the line that opened a block scalar, while inside it
  yaml.split("\n").forEach((line, i) => {
    const text = line.trim();
    if (block !== null) {
      if (text === "" || indent(line) > block) return;
      block = null;
    }
    if (text === "" || text.startsWith("#") || text === "---") return;
    if (!KEY.test(text) && !/^-(\s|$)/.test(text)) stray.push(`${i + 1}: ${text}`);
    if (BLOCK_SCALAR.test(text.replace(/\s+#.*$/, ""))) block = indent(line);
  });
  return stray;
}

/**
 * The lines of the block `key` opens in `yaml`, at the indent of `key`'s line: the value on its own line, then every
 * deeper line, comments and blank lines dropped. `null` when no line at that indent opens it.
 */
function block(yaml: string, key: string, at = 0): string[] | null {
  const lines = yaml.split("\n");
  const start = lines.findIndex((l) => indent(l) === at && l.trimStart().startsWith(`${key}:`));
  if (start < 0) return null;
  const head = lines[start].trimStart().slice(key.length + 1).replace(/\s+#.*$/, "").trim();
  const body: string[] = head ? [head] : [];
  for (const l of lines.slice(start + 1)) {
    const text = l.trim();
    if (text === "" || text.startsWith("#")) continue;
    if (indent(l) <= at) break;
    body.push(text.replace(/\s+#.*$/, ""));
  }
  return body;
}

/** Why a top-level `permissions:` block grants more than reading, or null: each scope is read or none, or none at all. */
function writeScopes(lines: string[] | null): string | null {
  if (lines === null) return "no top-level permissions";
  if (lines.length === 1 && /^(read-all|\{\s*\})$/.test(lines[0])) return null;
  const flow = lines.length === 1 && /^\{(.*)\}$/.exec(lines[0]);
  const scopes = flow ? flow[1].split(",").map((x) => x.trim()) : lines;
  const bad = scopes.filter((x) => !/^[\w-]+:\s*(read|none)$/.test(x));
  return bad.length ? `grants ${bad.join(", ")}` : null;
}

describe("block and writeScopes", () => {
  // Audit pack-argus-sightline-55d339511e: any top-level permissions block passed, write-all included.
  it("pass only a read-only top-level token", () => {
    const perms = (y: string) => writeScopes(block(y, "permissions"));
    expect(perms("permissions:\n  contents: read\n  actions: read # gate\n\njobs:\n  a:\n    permissions:\n      contents: write")).toBeNull();
    expect(perms("permissions: {}\njobs:")).toBeNull();
    expect(perms("permissions: read-all\n")).toBeNull();
    expect(perms("permissions: { contents: read, pages: none }\n")).toBeNull();
    expect(perms("permissions: write-all\n")).toMatch(/write-all/);
    expect(perms("permissions: { contents: write }\n")).toMatch(/contents: write/);
    expect(perms("permissions:\n  contents: read\n  packages: write\n")).toMatch(/packages: write/);
    expect(perms("jobs:\n  a:\n    permissions:\n      contents: read\n")).toMatch(/no top-level/);
  });

  // Audit pack-argus-sightline-55a090a20a: default-days counted only as the first key under cooldown.
  it("read a key anywhere in its block", () => {
    const yaml = "  - package-ecosystem: npm\n    cooldown:\n      semver-major-days: 30\n      default-days: 7\n    schedule:\n      interval: weekly";
    expect(block(yaml, "cooldown", 4)).toEqual(["semver-major-days: 30", "default-days: 7"]);
    expect(block("cooldown: {default-days: 3}", "cooldown")).toEqual(["{default-days: 3}"]);
    expect(cooldownDays(yaml)).toEqual([7]);
    expect(cooldownDays("  - package-ecosystem: npm\n    cooldown: { semver-major-days: 30, default-days: 3 }\n")).toEqual([3]);
    expect(cooldownDays("  - package-ecosystem: npm\n    cooldown:\n      semver-major-days: 30\n")).toEqual([null]);
  });
});

/** Each Dependabot update's cooldown `default-days`, in order: null where an update sets none. */
function cooldownDays(config: string): (number | null)[] {
  return config.split(/^(?=\s*- package-ecosystem:)/m).filter((u) => /^\s*- package-ecosystem:/.test(u)).map((u) => {
    const at = /^( *)cooldown:/m.exec(u);
    const lines = at ? block(u, "cooldown", at[1].length) ?? [] : [];
    const days = lines.join(",").match(/(?:^|[{,\s])default-days:\s*(\d+)/);
    return days ? Number(days[1]) : null;
  });
}

/** Each `uses:` step or job key in a workflow, with its ref and whatever follows it on the line. */
function usesRefs(text: string): { ref: string; rest: string }[] {
  return [...text.matchAll(/^\s*(?:-\s+)?uses:\s*(\S+)(.*)$/gm)].map(([, ref, rest]) => ({ ref, rest }));
}

/** The lines outside a comment that hold a `uses:` key, however the YAML spaces it. */
function usesLines(text: string): number {
  return text.split("\n").filter((l) => /(?:^|[\s{,-])uses\s*:/.test(l.replace(/(^|\s)#.*$/, ""))).length;
}

describe("usesRefs", () => {
  // Audit pack-argus-sightline-021c6eebb5: only `- uses:` with one space was read, so `-   uses: x/y@v4` passed unchecked.
  it("reads a `uses:` however many spaces follow the dash, and counts every line that names one", () => {
    const text = ["    steps:", "      - uses: a/b@0 # v1", "      -   uses: c/d@v4", "      -\tuses: e/f@v4", "    uses: ./g.yml", "      # uses: not/a@step"].join("\n");
    expect(usesRefs(text).map((u) => u.ref)).toEqual(["a/b@0", "c/d@v4", "e/f@v4", "./g.yml"]);
    expect(usesLines(text)).toBe(4);
    expect(usesLines("      - { uses: h/i@v4 }")).toBe(1);
    expect(usesRefs("      - { uses: h/i@v4 }")).toHaveLength(0);
  });
});

describe("strayLines", () => {
  it("finds a key that lost its colon", () => {
    expect(strayLines("jobs:\n  a:\n    steps\n      - run: x\n")).toEqual(["3: steps"]);
  });

  it("passes entries, items, comments, flow values and block scalars", () => {
    const ok = [
      "on:",
      "  push:",
      '    tags: ["v*"]',
      "# a comment",
      "jobs:",
      "  a:",
      "    if: >-",
      "      github.event_name != 'x' ||",
      "      true",
      "    steps:",
      "      - uses: x/y@0 # v1",
      "      - run: |",
      "          echo one",
      "",
      "          BODY",
      "      - name: n",
      "        run: echo",
    ].join("\n");
    expect(strayLines(ok)).toEqual([]);
  });
});

describe(".github", () => {
  it("every workflow and dependabot.yml has a well-formed line structure", () => {
    for (const f of [...workflows, ".github/dependabot.yml"]) expect(strayLines(read(f)), f).toEqual([]);
  });

  it("every workflow sets a read-only top-level token scope, so no job runs with the repository default", () => {
    for (const f of workflows) expect(writeScopes(block(read(f), "permissions")), f).toBeNull();
  });

  it("every action or reusable workflow from another repo is pinned to a commit SHA, with its version beside it", () => {
    const uses = workflows.flatMap((f) => usesRefs(read(f)).map(({ ref, rest }) => ({ f, ref, rest })));
    expect(uses.length).toBeGreaterThan(0);
    // Every line that names a `uses:` key was read, so none can slip past in a spacing the pattern missed.
    for (const f of workflows) expect(usesRefs(read(f)), f).toHaveLength(usesLines(read(f)));
    for (const { f, ref, rest } of uses) {
      if (ref.startsWith("./")) continue;
      expect(ref, f).toMatch(/^[\w.-]+\/[\w./-]+@[0-9a-f]{40}$/);
      expect(rest, `${f}: ${ref}`).toMatch(/^\s+# v\d+(\.\d+)*$/);
    }
  });

  it("Dependabot waits at least a day before proposing a newly published version", () => {
    const days = cooldownDays(read(".github/dependabot.yml"));
    expect(days.length).toBeGreaterThan(0);
    for (const d of days) expect(d).toBeGreaterThanOrEqual(1);
  });

  it("the Pages deploy queues by the ref it deploys and never cancels a release", () => {
    const pages = read(".github/workflows/pages.yml");
    const group = /^\s+group:\s*(.*)$/m.exec(pages)?.[1] ?? "";
    expect(group).toContain("github.event.workflow_run.head_branch");
    expect(pages).toMatch(/^\s+cancel-in-progress:\s*\$\{\{\s*!startsWith\(github\.ref, 'refs\/tags\/'\)\s*\}\}$/m);
  });

  // Audit pack-argus-sightline-eef573b160: a v* tag deployed to production after npm test alone, without CI's checks.
  it("the Pages deploy sends a release tag to production only once CI has passed on the tagged commit", () => {
    const pages = read(".github/workflows/pages.yml");
    expect(pages).toMatch(/^ {2}actions: read\b/m);
    const steps = pages.split(/\n(?= {6}- )/);
    const gate = steps.findIndex((s) => /startsWith\(github\.ref, 'refs\/tags\/'\)/.test(s) && /gh run list[^\n]*--workflow CI[^\n]*--commit "\$SHA"/.test(s));
    expect(gate).toBeGreaterThan(-1);
    expect(steps[gate]).toMatch(/\.conclusion == "success"/);
    // Audit pack-argus-sightline-46edab2e62: an empty run list (CI not started yet) ended the wait, so the release failed.
    expect(steps[gate]).toMatch(/jq -e 'length > 0 and all\(\.\[\]; \.status == "completed"\)'/);
    expect(steps[gate]).not.toMatch(/any\(\.\[\]; \.status != "completed"\)/);
    const deploy = steps.findIndex((s) => /step: deploy/.test(s));
    expect(gate).toBeLessThan(deploy);
  });

  // Audit pack-argus-sightline-1ca051cf1c: a second push to dev cancelled the first commit's run, so it was never verified.
  it("CI cancels an older run only on a pull request", () => {
    const ci = block(read(".github/workflows/ci.yml"), "concurrency") ?? [];
    expect(ci).toContain("cancel-in-progress: ${{ github.event_name == 'pull_request' }}");
  });

  // Audit pack-argus-sightline-3b44d6eb69: the dh-shared check ran vendor/dh/sync-shared.mjs, which a change can edit.
  it("the dh-shared check runs the published checker, not the copy under review", () => {
    const job = (block(read(".github/workflows/ci.yml"), "dh-shared", 2) ?? []).join("\n");
    expect(job).toMatch(/curl -fsSL --proto '=https' https:\/\/dragonhound\.dev\/brand\/v1\/sync-shared\.mjs -o "\$RUNNER_TEMP\/sync-shared\.mjs"/);
    expect(job).toMatch(/node "\$RUNNER_TEMP\/sync-shared\.mjs" --check \. --against https:\/\/dragonhound\.dev\/brand\/v1\/manifest\.json/);
    expect(job).not.toMatch(/node vendor\/dh\//);
  });

  // Audit pack-argus-sightline-befeea5073: a manual run deployed any branch it was started on.
  it("a manual Pages deploy runs only on dev or a release tag", () => {
    const cond = (block(read(".github/workflows/pages.yml"), "if", 4) ?? []).join(" ");
    const dispatch = /\(github\.event_name == 'workflow_dispatch' && (\([^()]*(?:\([^()]*\)[^()]*)*\))\)/.exec(cond);
    expect(dispatch?.[1]).toBe("(github.ref == 'refs/heads/dev' || startsWith(github.ref, 'refs/tags/v'))");
    // Every other clause names its own event, so a dispatch can't pass through one of them.
    const clauses = cond.replace(/^>-\s*/, "").replace(dispatch?.[0] ?? "", "").split(/\s\|\|\s(?![^()]*\))/).filter((c) => c.trim());
    for (const c of clauses) expect(c, c).toMatch(/github\.event_name == '(push|workflow_run)'/);
  });
});
