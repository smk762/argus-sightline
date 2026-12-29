import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { JobSidecar } from "@/lib/generated/survey";
import { madeWith } from "@/lib/provenance";
import { sharedGrid, surfaceGrid } from "@/lib/surfaceGrid";

const tape = (): JobSidecar =>
  JSON.parse(readFileSync(new URL("../../public/data-tape/jobs/usgs-3dep/job.json", import.meta.url), "utf8"));

/** The recorded job after its CHM alone was rebuilt at 1 m: the last run's grid is the CHM's. */
const chmRebuilt = (): JobSidecar => {
  const job = tape();
  const coarse = { ...job.surfaces!.grid, res: 1, width: 360, height: 360 };
  job.surfaces!.grid = coarse;
  job.products!.chm.meta = { ...job.products!.chm.meta, grid: coarse };
  return job;
};

describe("surface grids", () => {
  it("are one grid when a run built every surface", () => {
    const job = tape();
    expect(sharedGrid(job)).toEqual(job.surfaces!.grid);
    expect(madeWith(job, "surfaces")!.params).toContainEqual(["res", "0.5 m"]);
  });

  it("are each surface's own after a partial re-run at another resolution", () => {
    const job = chmRebuilt();
    expect(sharedGrid(job)).toBeNull();
    expect(surfaceGrid(job, "dtm")!.res).toBe(0.5);
    expect(surfaceGrid(job, "chm")!.res).toBe(1);
    expect(madeWith(job, "surfaces")!.params).toContainEqual(["res", "DTM 0.5 m, DSM 0.5 m, CHM 1 m"]);
  });

  it("fall back to the last run's for a product that records none", () => {
    const job = tape();
    job.products!.dsm.meta = {};
    expect(surfaceGrid(job, "dsm")).toEqual(job.surfaces!.grid);
  });
});
