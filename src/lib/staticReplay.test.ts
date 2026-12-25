// Audit pack-argus-sightline-783c5b79b3: static replay must fail a recorded `error` the way live runStep does.
import { afterEach, describe, expect, it, vi } from "vitest";

const tape = (events: { t: number; event: string; data: unknown }[]) => ({
  tape: 1,
  recorded_at: "2026-01-01T00:00:00Z",
  survey: { commit: "abc", version: "0" },
  job: "job-1",
  runs: [{ job: "job-1", step: "qa", body: {}, events }],
  views: { "job-1": [] },
  products: { "job-1": {} },
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.resetModules();
});

async function replay(events: { t: number; event: string; data: unknown }[]) {
  vi.resetModules();
  vi.stubEnv("NEXT_PUBLIC_SIGHTLINE_TAPE_URL", "/data-tape");
  vi.stubGlobal("fetch", async (input: string) => {
    if (String(input).endsWith("/tape.json")) return new Response(JSON.stringify(tape(events)), { status: 200 });
    return new Response("not found", { status: 404 });
  });
  const api = await import("@/lib/staticApi");
  const { StepFailed } = await import("@/lib/stepFailed");
  vi.useFakeTimers();
  const seen: string[] = [];
  const run = api.replayStep("job-1", "qa", (e) => seen.push(e.event));
  const settled = run.then(
    (done) => ({ ok: true as const, done }),
    (err: unknown) => ({ ok: false as const, err }),
  );
  await vi.runAllTimersAsync();
  vi.useRealTimers();
  return { seen, result: await settled, StepFailed };
}

describe("static replay error events", () => {
  it("throws StepFailed on a recorded error, even when a done event follows", async () => {
    const { seen, result, StepFailed } = await replay([
      { t: 0, event: "start", data: { job: "job-1", step: "qa" } },
      { t: 1, event: "error", data: { message: "qa failed", stderr: "tail" } },
      { t: 2, event: "done", data: { job: "job-1", step: "qa", result: {}, products: [], warnings: [] } },
    ]);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.err).toBeInstanceOf(StepFailed);
    expect((result.err as InstanceType<typeof StepFailed>).message).toBe("qa failed");
    expect((result.err as InstanceType<typeof StepFailed>).stderr).toBe("tail");
    expect(seen).toEqual(["start", "error"]);
  });

  it("throws StepFailed when the recording ends on error with no done", async () => {
    const { result, StepFailed } = await replay([
      { t: 0, event: "start", data: { job: "job-1", step: "qa" } },
      { t: 1, event: "error", data: { message: "qa failed" } },
    ]);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.err).toBeInstanceOf(StepFailed);
  });
});
