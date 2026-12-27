import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { JobSidecar } from "@/lib/generated/survey";
import { reingestSeed } from "@/lib/reingest";

const tape = (): JobSidecar =>
  JSON.parse(readFileSync(new URL("../../public/data-tape/jobs/usgs-3dep/job.json", import.meta.url), "utf8"));

describe("reingestSeed: a forced re-ingest keeps the job's recorded settings", () => {
  it("reads back the working CRS, the assumed vertical datum and the grid from a recorded job", () => {
    const { settings, unrecovered } = reingestSeed(tape(), []);
    expect(settings.target).toBe("EPSG:6340+5703");
    expect(settings.assume).toBe("EPSG:5703");
    expect(settings.res).toBe(0.5);
    expect(settings.interval).toBe(2);
    // PROJ chose the operation and the file's CRS was used: nothing to pin or override.
    expect(settings.operation).toBeUndefined();
    expect(settings.source).toBeUndefined();
    expect(unrecovered).toEqual([]);
  });

  it("keeps a pinned operation, a source override and a crop it can name", () => {
    const job = tape();
    const rec = job.ingest!;
    rec.source_crs = { ...rec.source_crs, source: "user", vertical_assumed: null };
    job.crs = { ...job.crs!, vertical_assumed: null };
    rec.transform = { ...rec.transform!, chosen_by: "user" };
    rec.cropped = true;
    rec.crop = "site.geojson (2 polygon(s))";
    const { settings, unrecovered } = reingestSeed(job, ["other.geojson", "pads/site.geojson"]);
    expect(settings.source).toBe(rec.source_crs.definition);
    expect(settings.operation).toBe(rec.transform.name);
    expect(settings.crop).toBe("pads/site.geojson");
    expect(settings.assume).toBeUndefined();
    expect(unrecovered).toEqual([]);
  });

  it("says what it can't read back rather than dropping it silently", () => {
    const job = tape();
    const rec = job.ingest!;
    rec.source_crs = { ...rec.source_crs, source: "user" };
    rec.cropped = true;
    rec.crop = "gone.geojson (1 polygon(s))";
    const { settings, unrecovered } = reingestSeed(job, ["a/gone.geojson", "b/gone.geojson"]);
    expect(settings.source).toBeUndefined();
    expect(settings.crop).toBeUndefined();
    expect(unrecovered).toHaveLength(2);
    expect(unrecovered.join(" ")).toMatch(/source CRS override.*crop \(gone\.geojson/);
  });

  it("seeds nothing for a job that was never ingested", () => {
    expect(reingestSeed(null, [])).toEqual({ settings: {}, unrecovered: [] });
    expect(reingestSeed({ ...tape(), ingest: null }, [])).toEqual({ settings: {}, unrecovered: [] });
  });
});
