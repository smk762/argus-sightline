import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { tapeProblems } from "../../scripts/check-static.mjs";

const TAPE = "data-tape";
let out: string;

function put(rel: string, body = "{}") {
  const file = join(out, rel);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, body);
}

/** An export with a complete tape for job `j` (one view, one product), so a test can break one thing at a time. */
function exportWithTape(tape: unknown = { views: { j: ["dtm"] }, products: { j: { dtm: "jobs/j/products/dtm.tif" } } }) {
  out = mkdtempSync(join(tmpdir(), "check-static-"));
  for (const f of ["health.json", "doctor.json", "inputs.json", "jobs.json", "PROVENANCE.md", "jobs/j/job.json"]) put(`${TAPE}/${f}`);
  put(`${TAPE}/jobs/j/web/dtm.json`, JSON.stringify({ url: "jobs/j/web/dtm.png" }));
  put(`${TAPE}/jobs/j/web/dtm.png`, "");
  put(`${TAPE}/jobs/j/products/dtm.tif`, "");
  put("jobs/j/index.html", "");
  put(`${TAPE}/tape.json`, typeof tape === "string" ? tape : JSON.stringify(tape));
}

afterEach(() => rmSync(out, { recursive: true, force: true }));

describe("tapeProblems", () => {
  it("passes a complete tape", () => {
    exportWithTape();
    expect(tapeProblems(out, TAPE)).toEqual([]);
  });

  // Audit pack-argus-sightline-1a5ea169b6: a named view that wasn't exported crashed the checker (ENOENT).
  it("reports a missing view file and keeps checking the rest", () => {
    exportWithTape();
    rmSync(join(out, TAPE, "jobs/j/web/dtm.json"));
    rmSync(join(out, TAPE, "jobs/j/products/dtm.tif"));
    expect(tapeProblems(out, TAPE)).toEqual(["tape file missing: jobs/j/web/dtm.json", "tape file missing: jobs/j/products/dtm.tif"]);
  });

  it("reports a view file that isn't JSON", () => {
    exportWithTape();
    put(`${TAPE}/jobs/j/web/dtm.json`, "not json");
    expect(tapeProblems(out, TAPE)).toEqual([expect.stringMatching(/^jobs\/j\/web\/dtm\.json is not valid JSON/)]);
  });

  // Audit pack-argus-sightline-05e510e34b: a tape without `views` or `products`, or not JSON at all, threw.
  it("reports a tape with no views or products, or that isn't JSON, instead of throwing", () => {
    exportWithTape({});
    expect(tapeProblems(out, TAPE)).toEqual(["tape.json has no views", "tape.json has no products"]);
    rmSync(out, { recursive: true, force: true });
    exportWithTape("{ truncated");
    expect(tapeProblems(out, TAPE)).toEqual([expect.stringMatching(/^tape\.json is not valid JSON/)]);
  });

  it("reports a missing tape", () => {
    exportWithTape();
    rmSync(join(out, TAPE, "tape.json"));
    expect(tapeProblems(out, TAPE)).toEqual([`no tape at ${join(out, TAPE, "tape.json")}`]);
  });
});
