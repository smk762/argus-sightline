// Runs survey-drift.yml's script with stubs for `gh`, which answers the compare API from a file list, and `jq`.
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
  const stubs = {
    gh: `#!/bin/sh
case "$1 $2 $4" in
  "api repos/smk762/argus-survey/commits/dev "*) echo abc123 ;;
  "api "*" .ahead_by") echo 2 ;;
  "api "*) cat "$FILES" ;;
  "issue list "*) echo 71 ;;
  *) echo "gh $1 $2" >>"$CALLS" ;;
esac
`,
    jq: "#!/bin/sh\necho 0000000\n",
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
  // argus-sightline#71: two CI-only commits on survey kept the issue open, with nothing here to sync.
  it("closes the issue when survey changed only what this repo never uses", () => {
    expect(drift(".github/workflows/ci.yml", ".suite-rules-baseline.json", ".copier-answers.yml", "tests/test_api.py")).toBe("gh issue close");
    expect(drift()).toBe("gh issue close");
  });

  it("keeps the issue for source, docs, a path it doesn't know, or a compare too long to list", () => {
    for (const name of ["src/argus_survey/models.py", "docs/api.md", "README.md", "pyproject.toml", "new/thing", "300+"]) {
      expect(drift(".github/workflows/ci.yml", name), name).toBe("gh issue edit");
    }
  });
});
