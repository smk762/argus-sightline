/** The change panel's request (measure.tsx). */

import type { ChangeBody } from "@/lib/generated/survey";

export interface ChangeFields {
  against: string;
  surface: "dsm" | "dtm";
  lodMode: "value" | "accuracy";
  /** The fixed level of detection in metres; null while the field is empty. */
  lod: number | null;
  polygon: string;
}

/** The body to send, or null when a fixed level of detection is wanted and none is entered: empty is not 0. */
export function changeBody({ against, surface, lodMode, lod, polygon }: ChangeFields): ChangeBody | null {
  const fixed = lodMode === "value";
  if (fixed && lod === null) return null;
  return { against, surface, lod: fixed ? lod : null, lod_from_accuracy: !fixed, polygon: polygon || null };
}
