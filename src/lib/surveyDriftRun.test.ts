// Runs survey-drift.yml's script with a stub `gh`, which answers the compare API from a file list through real jq.
import { execFileSync } from "node:child_process";
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const root = join(__dirname, "..", "..");
const workflow = readFileSync(join(root, ".github", "workflows", "survey-drift.yml"), "utf8");
const script = workflow.split("        run: |\n")[1].replace(/^ {10}/gm, "");

let bin = "";
beforeAll(() => {
  bin = mkdtempSync(join(tmpdir(), "drift-gh-"));
  const stub = `#!/bin/sh
case "$1 $2" in
  "api repos/smk762/argus-survey/commits/dev") echo abc123 ;;
  "api "*) jq -r "$4" "$FILES" ;;
  "issue list") echo 71 ;;
  *) echo "gh $1 $2" >>"$CALLS" ;;
esac
`;
  writeFileSync(join(bin, "gh"), stub);
  chmodSync(join(bin, "gh"), 0o755);
});
afterAll(() => rmSync(bin, { recursive: true, force: true }));

/** What the script does to the open drift issue when survey dev is two commits ahead, touching `files`. */
function drift(...files: { filename: string; previous_filename?: string }[]): string {
  const list = join(bin, "compare.json");
  const calls = join(bin, "calls");
  writeFileSync(list, JSON.stringify({ ahead_by: 2, files }));
  writeFileSync(calls, "");
  const env = { ...process.env, PATH: `${bin}:${process.env.PATH}`, FILES: list, CALLS: calls, GITHUB_REPOSITORY: "o/r" };
  execFileSync("bash", ["-e", "-c", script], { cwd: root, env, stdio: "pipe" });
  return readFileSync(calls, "utf8").trim();
}

describe("survey-drift.yml", () => {
  // argus-sightline#71: two CI-only commits on survey kept the issue open, with nothing here to sync.
  it("closes the issue when survey changed only what this repo never uses", () => {
    const files = [".github/workflows/ci.yml", ".suite-rules-baseline.json", ".copier-answers.yml", "tests/test_api.py"];
    expect(drift(...files.map((filename) => ({ filename })))).toBe("gh issue close");
  });

  it("keeps the issue for source, docs, a path it doesn't know, or a file moved out of the source", () => {
    for (const filename of ["src/argus_survey/models.py", "docs/api.md", "README.md", "pyproject.toml", "new/thing"]) {
      expect(drift({ filename: ".github/workflows/ci.yml" }, { filename }), filename).toBe("gh issue edit");
    }
    expect(drift({ filename: "tests/old.py", previous_filename: "src/argus_survey/old.py" })).toBe("gh issue edit");
  });
});
