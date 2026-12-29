// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { JobSidecar } from "@/lib/generated/survey";
import { SurfacesPanel } from "@/components/workspace/panels/model";

let sidecar: JobSidecar;
vi.mock("@/components/workspace/context", async (actual) => ({ ...(await actual<object>()), useWorkspace: () => ({ sidecar }) }));
vi.mock("@/components/workspace/panels/StepPanel", async (actual) => ({
  ...(await actual<object>()),
  useStepRun: () => ({ busy: false, outcome: null, run: vi.fn() }),
}));

afterEach(cleanup);

const tape = (): JobSidecar =>
  JSON.parse(readFileSync(join(process.cwd(), "public/data-tape/jobs/usgs-3dep/job.json"), "utf8"));

describe("SurfacesPanel grid", () => {
  it("heads the surfaces with their one grid", () => {
    sidecar = tape();
    render(<SurfacesPanel blocked={false} />);
    expect(screen.queryByText(/^Grid · 0\.50? m/)).not.toBeNull();
  });

  it("gives each surface its own grid when a partial re-run left them apart", () => {
    sidecar = tape();
    const coarse = { ...sidecar.surfaces!.grid, res: 1, width: 360, height: 360 };
    sidecar.surfaces!.grid = coarse;
    sidecar.products!.chm.meta = { ...sidecar.products!.chm.meta, grid: coarse };
    render(<SurfacesPanel blocked={false} />);
    expect(screen.queryByText(/^Grid · /)).toBeNull();
    expect(screen.queryAllByText(/^grid 0\.50? m/)).toHaveLength(2);
    expect(screen.queryAllByText(/^grid 1(\.00?)? m · 360 × 360/)).toHaveLength(1);
  });
});
