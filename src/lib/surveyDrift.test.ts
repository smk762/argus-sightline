/**
 * The drift issue that .github/workflows/survey-drift.yml keeps (the networked half of the sync rule, beside
 * sync.test.ts). The script runs `gh` on a schedule, so this reads its text: it finds its own issue by the exact
 * title, and closes it once the pin catches up.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const workflow = readFileSync(join(__dirname, "..", "..", ".github", "workflows", "survey-drift.yml"), "utf8");
const at = (needle: string | RegExp): number => {
  const i = typeof needle === "string" ? workflow.indexOf(needle) : workflow.search(needle);
  expect(i, String(needle)).toBeGreaterThanOrEqual(0);
  return i;
};

describe("survey-drift.yml's issue", () => {
  // Audit pack-argus-sightline-7c7d1c4e66: search matches words, and the first hit's body was replaced.
  it("is found by its exact title, never by the first search hit", () => {
    const lookup = /^\s*existing=\$\(.*gh issue list[\s\S]*?\)$/m.exec(workflow)?.[0] ?? "";
    expect(lookup).toContain('TITLE="$title"');
    expect(lookup).toContain("--json number,title");
    expect(lookup).toContain("select(.title == env.TITLE)");
    expect(lookup).not.toMatch(/--jq '\.\[0\]/);
  });

  // Audit pack-argus-sightline-0b94d08335: a ranked search page could miss the issue, and a duplicate was opened daily.
  it("is looked for among all open issues, not a page of search results", () => {
    const lookup = /^\s*existing=\$\(.*gh issue list[\s\S]*?\)$/m.exec(workflow)?.[0] ?? "";
    expect(lookup).toContain("--state open");
    expect(lookup).not.toContain("--search");
    // `gh issue list` pages until the limit; its default is 30.
    expect(Number(/--limit (\d+)/.exec(lookup)?.[1] ?? 0)).toBeGreaterThanOrEqual(10_000);
  });

  // A release's merge commit is on survey's main alone: compared by sha, a pin at a release read as behind for ever.
  it("counts the commits dev has and the pin lacks, not whether the shas match", () => {
    expect(workflow).toContain('compare/${pinned}...${head}" --jq .ahead_by');
    expect(workflow).not.toContain('"$pinned" = "$head"');
  });

  // Audit pack-argus-sightline-3af176fd98: the caught-up path exited without touching the open issue.
  it("is closed once the pin catches up, and edited or opened only while it is behind", () => {
    const lookup = at(/^\s*existing=\$\(/m);
    const caughtUp = at('if [ "$behind" = 0 ]; then');
    const close = at('gh issue close "$existing"');
    const exit = workflow.indexOf("exit 0", caughtUp);
    const edit = at('gh issue edit "$existing"');
    expect(lookup).toBeLessThan(caughtUp);
    expect(caughtUp).toBeLessThan(close);
    expect(close).toBeLessThan(exit);
    expect(exit).toBeLessThan(edit);
  });
});
