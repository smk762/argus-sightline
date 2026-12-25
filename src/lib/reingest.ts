/**
 * What a forced re-ingest starts from: the settings the job's last ingest recorded, read back from `job.json`, so
 * replacing the cloud doesn't silently fall back to the file's CRS, no assumption, no pinned operation and no crop.
 * Pure, and only echoes what the server recorded; anything the record can't give back unambiguously stays empty
 * and is listed in `unrecovered`, and the panel shows every field so the user sees what will be sent.
 */

import type { JobSidecar } from "@/lib/generated/survey";

export interface IngestSettings {
  target: string;
  source: string;
  assume: string;
  operation: string;
  crop: string;
  res: number | null;
  interval: number | null;
}

export interface ReingestSeed {
  settings: Partial<IngestSettings>;
  /** What the last ingest used that couldn't be read back (shown so the user re-chooses it). */
  unrecovered: string[];
}

/** The server records an assumption as `--assume-vertical <value>: <why>` (argus-survey `ingest.resolve_source_crs`). */
const ASSUMED = /^--assume-vertical (\S+): /;

/** A crop is recorded as `<file name> (<n> polygon(s))`. */
const CROPPED = /^(.+) \(\d+ polygon\(s\)\)$/;

export function reingestSeed(sidecar: JobSidecar | null, vectors: readonly string[]): ReingestSeed {
  const settings: Partial<IngestSettings> = {};
  const unrecovered: string[] = [];
  const rec = sidecar?.ingest;
  if (!sidecar || !rec) return { settings, unrecovered };

  // A working CRS other than the source's was asked for (the server marks it "transformed" only then).
  if (sidecar.crs?.source === "transformed") settings.target = sidecar.crs.definition;

  const assumedNote = rec.source_crs.vertical_assumed ?? sidecar.crs?.vertical_assumed ?? null;
  if (assumedNote) {
    const m = ASSUMED.exec(assumedNote);
    if (m) settings.assume = m[1];
    else unrecovered.push(`assumed vertical datum (${assumedNote})`);
  }

  if (rec.source_crs.source === "user") {
    // With an assumption, the recorded definition already carries the assumed heights, so it isn't what was typed.
    if (assumedNote) unrecovered.push(`source CRS override (recorded as ${rec.source_crs.definition})`);
    else settings.source = rec.source_crs.definition;
  }

  if (rec.transform?.chosen_by === "user") settings.operation = rec.transform.name;

  if (rec.cropped && rec.crop) {
    const name = CROPPED.exec(rec.crop)?.[1] ?? rec.crop;
    const hits = vectors.filter((v) => v === name || v.split("/").pop() === name);
    if (hits.length === 1) settings.crop = hits[0];
    else unrecovered.push(`crop (${rec.crop})`);
  }

  const res = sidecar.surfaces?.grid?.res;
  if (typeof res === "number") settings.res = res;
  const interval = sidecar.contours?.interval;
  if (typeof interval === "number") settings.interval = interval;

  return { settings, unrecovered };
}
