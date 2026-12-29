// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { WorkspaceContext, type WorkspaceState } from "@/components/workspace/context";
import { MapView } from "@/components/workspace/MapView";

vi.mock("@/lib/runtimeConfig", () => ({
  runtimeConfig: () => ({ surveyUrl: "", studioUrl: "", basemapUrl: "", basemapAttribution: "" }),
}));
vi.mock("@/lib/surveyApi", () => ({
  getRasterView: vi.fn(),
  getVectorView: vi.fn(),
}));
vi.mock("@/lib/theme", () => ({ subscribeTheme: () => () => {} }));

vi.mock("maplibre-gl", () => {
  class Map {
    canvas = document.createElement("canvas");
    on(ev: string, fn: () => void) {
      if (ev === "load") fn();
      return this;
    }
    addControl() {
      return this;
    }
    addSource() {}
    addLayer() {}
    getLayer() {
      return undefined;
    }
    getSource() {
      return { setData() {} };
    }
    getCenter() {
      return { lng: 115.86, lat: -31.95 };
    }
    setPaintProperty() {}
    remove() {}
    dragPan = { disable() {}, enable() {} };
    doubleClickZoom = { disable() {}, enable() {} };
    getCanvas() {
      return this.canvas;
    }
  }
  return {
    Map,
    NavigationControl: class {},
    ScaleControl: class {},
    setWorkerUrl() {},
    getVersion: () => "6.0.0",
  };
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function workspace(over: Partial<WorkspaceState> = {}): WorkspaceState {
  return {
    jobId: "demo",
    sidecar: null,
    health: null,
    inputs: null,
    jobs: [],
    kit: null,
    demo: false,
    canWrite: true,
    recorded: null,
    running: null,
    selected: "volume",
    select: () => {},
    run: async () => ({ ok: true }),
    results: {},
    drawing: "polygon",
    drawn: null,
    startDrawing: () => {},
    finishDrawing: () => {},
    clearDrawn: () => {},
    mapVersion: 0,
    showPoints: () => {},
    ...over,
  };
}

describe("MapView drawing", () => {
  // Audit pack-argus-sightline-c14a33d5a0: a new finishDrawing identity reset the in-progress vertices.
  it("keeps vertices already placed when finishDrawing changes identity", async () => {
    vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }));
    const first = workspace();
    const { rerender } = render(
      <WorkspaceContext.Provider value={first}>
        <MapView />
      </WorkspaceContext.Provider>,
    );
    await screen.findByRole("group", { name: "Polygon drawing" });
    const pts = () => Number(/(\d+) pts/.exec(screen.getByRole("group", { name: "Polygon drawing" }).textContent ?? "")?.[1] ?? 0);
    await vi.waitFor(() => {
      if (pts() < 2) screen.getByRole("button", { name: "Add centre" }).click();
      expect(pts()).toBeGreaterThanOrEqual(2);
    });
    const placed = pts();

    rerender(
      <WorkspaceContext.Provider value={workspace({ finishDrawing: () => {} })}>
        <MapView />
      </WorkspaceContext.Provider>,
    );
    expect(pts()).toBe(placed);
  });
});
