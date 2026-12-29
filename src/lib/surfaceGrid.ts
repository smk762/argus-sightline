// Which grid each surface was built on. `surfaces.grid` in job.json is the last run's, and that run may have rebuilt
// only some of the surfaces at another resolution; each product records its own (argus-survey surfaces.py, surface_grid).

import type { GridSpec, JobSidecar } from "@/lib/generated/survey";

/** The grid of one surface; the last run's stands in for a product that records none. Null before surfaces ran. */
export function surfaceGrid(sidecar: JobSidecar, kind: string): GridSpec | null {
  const own = sidecar.products?.[kind]?.meta?.grid as GridSpec | undefined;
  return own ?? sidecar.surfaces?.grid ?? null;
}

const key = (g: GridSpec | null) => g && [g.res, g.width, g.height, g.origin_x, g.origin_y].join();

/** The one grid every recorded surface is on, or null when they differ (or none is recorded). */
export function sharedGrid(sidecar: JobSidecar): GridSpec | null {
  const grids = Object.keys(sidecar.surfaces?.surfaces ?? {}).map((kind) => surfaceGrid(sidecar, kind));
  const first = grids[0] ?? sidecar.surfaces?.grid ?? null;
  return grids.every((g) => key(g) === key(first)) ? first : null;
}
