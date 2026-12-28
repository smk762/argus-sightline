import { describe, expect, it } from "vitest";
import { changeBody, type ChangeFields } from "@/lib/change";

const fields: ChangeFields = { against: "job-1", surface: "dsm", lodMode: "value", lod: 0.1, polygon: "" };

describe("changeBody", () => {
  // Audit pack-argus-sightline-73b59759e4: an emptied field ran change detection with a level of detection of 0.
  it("has no request while the fixed level of detection is empty", () => {
    expect(changeBody({ ...fields, lod: null })).toBeNull();
  });

  it("sends the level of detection as entered, 0 included", () => {
    for (const lod of [0, 0.1]) expect(changeBody({ ...fields, lod })).toMatchObject({ lod, lod_from_accuracy: false, polygon: null });
  });

  it("needs no number when the level of detection comes from accuracy", () => {
    expect(changeBody({ ...fields, lodMode: "accuracy", lod: null, polygon: "a.geojson" })).toEqual({
      against: "job-1",
      surface: "dsm",
      lod: null,
      lod_from_accuracy: true,
      polygon: "a.geojson",
    });
  });
});
