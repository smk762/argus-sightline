// The Bombadil spec runs in the browser; these checks hold the two guards the nightly packs named.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const spec = readFileSync(join(__dirname, "..", "..", "bombadil", "spec.ts"), "utf8");

describe("bombadil/spec.ts", () => {
  // Audit pack-argus-sightline-0d2c21928a: an empty job id fetched /data-tape/jobs//job.json on every state.
  it("fetches job.json only when the URL names a job", () => {
    expect(spec).toMatch(/if \(job && !\(job in known\)\)/);
    expect(spec).not.toMatch(/if \(!\(job in known\)\)/);
  });

  // Audit pack-argus-sightline-78b31c4a1d: includes("") is always true, so a blocked step with no title passed.
  it("does not treat an empty blocked-step title as a reason", () => {
    expect(spec).toMatch(/selected\.why\.trim\(\)\.length > 0 && panelText\.includes\(selected\.why\)/);
  });
});
