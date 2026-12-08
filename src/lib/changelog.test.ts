/**
 * CHANGELOG.md in the Keep a Changelog shape the release workflow reads: each release section names a change type
 * (Added, Changed, Fixed…) once, so a reader or a parser that takes the first matching heading misses nothing.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const changelog = readFileSync(join(__dirname, "..", "..", "CHANGELOG.md"), "utf8");

/** Each release section's change-type headings that appear more than once, keyed by the release heading. */
function repeatedTypes(text: string): Record<string, string[]> {
  const repeated: Record<string, string[]> = {};
  for (const section of text.split(/^(?=## )/m).filter((s) => s.startsWith("## "))) {
    const types = [...section.matchAll(/^### (.+)$/gm)].map(([, t]) => t.trim());
    const twice = types.filter((t, i) => types.indexOf(t) !== i);
    if (twice.length) repeated[section.split("\n")[0]] = [...new Set(twice)];
  }
  return repeated;
}

describe("CHANGELOG.md", () => {
  // Audit pack-argus-sightline-8aa248904c: [Unreleased] had two "### Changed" headings, the breaking change under the second.
  it("names each change type once per release", () => {
    expect(repeatedTypes("## [1]\n### Added\n- a\n### Changed\n- b\n## [0]\n### Added\n- c\n")).toEqual({});
    expect(repeatedTypes("## [1]\n### Changed\n- a\n### Changed\n- b\n")).toEqual({ "## [1]": ["Changed"] });
    expect(repeatedTypes(changelog)).toEqual({});
  });
});
