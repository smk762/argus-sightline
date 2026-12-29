// Runs survey-drift.yml's script with stubs for `gh`, which answers the compare API from a file list, and `jq`.
import { execFileSync } from "node:child_process";
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const root = join(__dirname, "..", "..");
const workflow = readFileSync(join(root, ".github", "workflows", "survey-drift.yml"), "utf8");

/** The drift step's `run:` block only, ending at the next line that is not part of that scalar. */
function driftScript(yaml: string): string {
  const lines = yaml.split("\n");
  const nameAt = lines.findIndex((l) => l.trim() === "- name: Compare the pin with argus-survey dev HEAD");
  if (nameAt < 0) throw new Error("survey-drift.yml has no Compare the pin step");
  const runAt = lines.findIndex((l, i) => i > nameAt && /^\s+run: \|/.test(l));
  if (runAt < 0) throw new Error("the drift step has no run block");
  const runIndent = lines[runAt].length - lines[runAt].trimStart().length;
  const body: string[] = [];
  for (const line of lines.slice(runAt + 1)) {
    if (line.trim() === "") {
      body.push("");
      continue;
    }
    const ind = line.length - line.trimStart().length;
    if (ind <= runIndent) break;
    body.push(line.slice(runIndent + 2));
  }
  return body.join("\n");
}

const script = driftScript(workflow);

let bin = "";
beforeAll(() => {
  bin = mkdtempSync(join(tmpdir(), "drift-gh-"));
  const stubs = {
    gh: `#!/usr/bin/env node
const fs = require("node:fs");
const args = process.argv.slice(2);
const jqAt = args.indexOf("--jq");
const expr = jqAt >= 0 ? args[jqAt + 1] : "";
const files = () => fs.readFileSync(process.env.FILES, "utf8").split(/\\n/).filter(Boolean);
if (args[0] === "api" && String(args[1]).includes("/commits/dev")) {
  if (expr && expr !== ".sha") { console.error("gh stub: unexpected --jq " + expr); process.exit(1); }
  process.stdout.write("abc123\\n");
  process.exit(0);
}
if (args[0] === "api" && String(args[1]).includes("/compare/")) {
  const list = files();
  if (expr === ".ahead_by") { process.stdout.write("2\\n"); process.exit(0); }
  if (!expr.includes(".files")) { console.error("gh stub: unexpected --jq " + expr); process.exit(1); }
  if (list.length >= 300) process.stdout.write("300+\\n");
  else process.stdout.write(list.join("\\n") + (list.length ? "\\n" : ""));
  process.exit(0);
}
if (args[0] === "issue" && args[1] === "list") {
  if (expr && !expr.includes("env.TITLE")) { console.error("gh stub: unexpected --jq " + expr); process.exit(1); }
  process.stdout.write("71\\n");
  process.exit(0);
}
fs.appendFileSync(process.env.CALLS, "gh " + args[0] + " " + args[1] + "\\n");
`,
    jq: `#!/usr/bin/env node
const fs = require("node:fs");
const args = process.argv.slice(2);
if (args[0] === "-r" && args[1] === ".survey.tag" && args[2]) {
  const tag = JSON.parse(fs.readFileSync(args[2], "utf8")).survey.tag;
  process.stdout.write(String(tag) + "\\n");
  process.exit(0);
}
console.error("jq stub: unexpected " + args.join(" "));
process.exit(1);
`,
  };
  for (const [name, body] of Object.entries(stubs)) {
    writeFileSync(join(bin, name), body);
    chmodSync(join(bin, name), 0o755);
  }
});
afterAll(() => rmSync(bin, { recursive: true, force: true }));

/** What the script does to the open drift issue when survey dev is ahead, the compare naming `files`. */
function drift(...files: string[]): string {
  const list = join(bin, "compare.txt");
  const calls = join(bin, "calls");
  writeFileSync(list, files.map((f) => `${f}\n`).join(""));
  writeFileSync(calls, "");
  const env = { ...process.env, PATH: `${bin}:${process.env.PATH}`, FILES: list, CALLS: calls, GITHUB_REPOSITORY: "o/r" };
  // `sh`, not bash: the Makefile's node image has no bash.
  execFileSync("sh", ["-e", "-c", script], { cwd: root, env, stdio: "pipe" });
  return readFileSync(calls, "utf8").trim();
}

describe("survey-drift.yml", () => {
  it("extracts only the Compare the pin step's run block", () => {
    expect(script).toMatch(/^pinned=\$\(jq -r \.survey\.tag schema\/pins\.json\)/m);
    expect(script).toContain("--jq .ahead_by");
    expect(script).not.toMatch(/^jobs:/m);
  });

  // argus-sightline#71: two CI-only commits on survey kept the issue open, with nothing here to sync.
  it("closes the issue when survey changed only what this repo never uses", () => {
    expect(drift(".github/workflows/ci.yml", ".suite-rules-baseline.json", ".copier-answers.yml", "tests/test_api.py")).toBe("gh issue close");
    expect(drift()).toBe("gh issue close");
  });

  it("keeps the issue for source, docs, a path it doesn't know, or a compare too long to list", () => {
    for (const name of ["src/argus_survey/models.py", "docs/api.md", "README.md", "pyproject.toml", "new/thing"]) {
      expect(drift(".github/workflows/ci.yml", name), name).toBe("gh issue edit");
    }
    const many = Array.from({ length: 300 }, (_, i) => `src/f${i}.py`);
    expect(drift(...many)).toBe("gh issue edit");
  });
});
