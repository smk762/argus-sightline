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

  it("every workflow sets a top-level token scope, so no job runs with the repository default", () => {
    for (const f of workflows) expect(read(f), f).toMatch(/^permissions:/m);
  });

  it("every action or reusable workflow from another repo is pinned to a commit SHA, with its version beside it", () => {
    const uses = workflows.flatMap((f) =>
      [...read(f).matchAll(/^\s*(?:- )?uses:\s*(\S+)(.*)$/gm)].map(([, ref, rest]) => ({ f, ref, rest })),
    );
    expect(uses.length).toBeGreaterThan(0);
    for (const { f, ref, rest } of uses) {
      if (ref.startsWith("./")) continue;
      expect(ref, f).toMatch(/^[\w.-]+\/[\w./-]+@[0-9a-f]{40}$/);
      expect(rest, `${f}: ${ref}`).toMatch(/^\s+# v\d+(\.\d+)*$/);
    }
  });

  it("Dependabot waits at least a day before proposing a newly published version", () => {
    const config = read(".github/dependabot.yml");
    const ecosystems = config.match(/^\s*- package-ecosystem:/gm) ?? [];
    const cooldowns = [...config.matchAll(/^\s*cooldown:\s*\n\s*default-days:\s*(\d+)/gm)];
    expect(ecosystems.length).toBeGreaterThan(0);
    expect(cooldowns).toHaveLength(ecosystems.length);
    for (const [, days] of cooldowns) expect(Number(days)).toBeGreaterThanOrEqual(1);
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
    const deploy = steps.findIndex((s) => /step: deploy/.test(s));
    expect(gate).toBeLessThan(deploy);
  });
});
