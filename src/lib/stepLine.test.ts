import { describe, expect, it } from "vitest";
import { stepLine } from "@/lib/stepLine";

describe("stepLine", () => {
  it("says a step started, finished or failed", () => {
    expect(stepLine({ step: "ground", state: "start" })).toBe("  ground …");
    expect(stepLine({ step: "ground", state: "done", seconds: 3 })).toMatch(/^ {2}ground done in 3/);
  });

  // argus-survey 0.4.0 added `failed`: a step that raised read as "done in …" just before its error.
  it("never calls a failed step done", () => {
    const line = stepLine({ step: "ground", state: "failed", seconds: 3 });
    expect(line).toMatch(/ground failed after 3/);
    expect(line).not.toContain("done");
  });
});
