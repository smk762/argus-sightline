// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Dashboard } from "@/components/Dashboard";
import { getDoctor, getHealth, getInputs, listJobs } from "@/lib/surveyApi";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/lib/surveyApi", async (actual) => ({
  ...(await actual<typeof import("@/lib/surveyApi")>()),
  getHealth: vi.fn(),
  getDoctor: vi.fn(),
  getInputs: vi.fn(),
  listJobs: vi.fn(),
}));

// Testing Library only unmounts by itself when vitest's globals are on.
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Dashboard demo card", () => {
  it("stops looking for the demo kit when argus-survey is unreachable", async () => {
    const down = () => Promise.reject(new Error("Failed to fetch"));
    vi.mocked(getHealth).mockImplementation(down);
    vi.mocked(getDoctor).mockImplementation(down);
    vi.mocked(getInputs).mockImplementation(down);
    vi.mocked(listJobs).mockImplementation(down);
    // The header's theme toggle asks for the system scheme, and jsdom has no matchMedia.
    vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }));

    render(<Dashboard />);
    expect(screen.queryByText("Looking for the demo kit…")).not.toBeNull();

    await screen.findByText("Can't look for the demo kit until argus-survey is reachable.");
    expect(screen.queryByText("Looking for the demo kit…")).toBeNull();
  });
});
