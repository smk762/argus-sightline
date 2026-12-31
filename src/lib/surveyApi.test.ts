// The live client's guards: read paths refuse job ids and kinds that URL normalisation would rewrite,
// a cancelled step stays an AbortError rather than looking like a dead server, and a read-only server
// gets no POST at all.
import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError, getJob, getRasterView, getVectorView, productUrl, runStep } from "@/lib/surveyApi";

const fetched: string[] = [];

afterEach(() => {
  vi.unstubAllGlobals();
  fetched.length = 0;
});

function stubFetch(handler: (url: string, init?: RequestInit) => Promise<Response>) {
  vi.stubGlobal("fetch", (input: string, init?: RequestInit) => {
    fetched.push(String(input));
    return handler(String(input), init);
  });
}

describe("read paths", () => {
  it("refuse '.' and '..' and other unsafe ids before the wire", async () => {
    stubFetch(async () => new Response("{}", { status: 200 }));
    for (const bad of ["..", ".", "a/b", ""]) {
      await expect(getJob(bad), bad).rejects.toBeInstanceOf(ApiError);
      await expect(getRasterView(bad, "hillshade"), bad).rejects.toBeInstanceOf(ApiError);
      await expect(getVectorView(bad, "boundary"), bad).rejects.toBeInstanceOf(ApiError);
      expect(productUrl(bad, "report"), bad).toBe("");
    }
    await expect(getVectorView("job-1", "..")).rejects.toBeInstanceOf(ApiError);
    expect(productUrl("job-1", "..")).toBe("");
    expect(fetched).toEqual([]);
  });

  it("still address a safe job", async () => {
    stubFetch(async () => new Response(JSON.stringify({ type: "FeatureCollection", features: [] }), { status: 200 }));
    expect(productUrl("job-1", "report")).toMatch(/\/jobs\/job-1\/report$/);
    await getVectorView("job-1", "boundary");
    expect(fetched.at(-1)).toMatch(/\/jobs\/job-1\/web\/boundary$/);
  });
});

describe("runStep", () => {
  it("hands back a cancel as an AbortError, not 'cannot reach argus-survey'", async () => {
    stubFetch(async (url, init) => {
      if (url.endsWith("/health")) return new Response(JSON.stringify({ read_only: false }), { status: 200 });
      const signal = init?.signal;
      return new Promise<Response>((_, reject) => {
        signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
      });
    });
    const ctl = new AbortController();
    const run = runStep("job-1", "qa", {}, () => {}, ctl.signal);
    await new Promise((r) => setTimeout(r, 0));
    ctl.abort();
    const err = await run.catch((e: unknown) => e);
    expect(err).not.toBeInstanceOf(ApiError);
    expect((err as Error).name).toBe("AbortError");
  });

  it("still reports a network failure as ApiError", async () => {
    stubFetch(async (url) => {
      if (url.endsWith("/health")) return new Response(JSON.stringify({ read_only: false }), { status: 200 });
      throw new TypeError("Failed to fetch");
    });
    await expect(runStep("job-1", "qa", {}, () => {})).rejects.toBeInstanceOf(ApiError);
  });

  /** A step stream that delivers `frames`, one per read, then drops. `error()` in `start` would discard them all. */
  const dropsAfter = (...frames: string[]) =>
    stubFetch(async (url) => {
      if (url.endsWith("/health")) return new Response(JSON.stringify({ read_only: false }), { status: 200 });
      const stream = new ReadableStream({
        pull(controller) {
          const next = frames.shift();
          if (next === undefined) controller.error(new TypeError("network error"));
          else controller.enqueue(new TextEncoder().encode(next));
        },
      });
      return new Response(stream, { status: 200, headers: { "Content-Type": "text/event-stream" } });
    });
  const START = 'event: start\ndata: {"job":"job-1","step":"qa"}\n\n';

  // Audit pack-argus-sightline-fef66eec49: a drop mid-stream used to surface as the raw TypeError from reader.read().
  it("reports a mid-stream network drop as ApiError, not a raw TypeError", async () => {
    dropsAfter(START);
    const seen: string[] = [];
    const err = await runStep("job-1", "qa", {}, (e) => seen.push(e.event)).catch((e: unknown) => e);
    expect(seen).toEqual(["start"]);
    expect(err).toBeInstanceOf(ApiError);
    expect(err).not.toBeInstanceOf(TypeError);
    expect((err as ApiError).message).toMatch(/stream failed/);
  });

  // Audit pack-argus-sightline-ca34944535: a reset after `done` reported a finished step as failed.
  it("keeps the result when the stream drops after done", async () => {
    dropsAfter(START, 'event: done\ndata: {"job":"job-1","step":"qa","products":[]}\n\n');
    await expect(runStep("job-1", "qa", {}, () => {})).resolves.toMatchObject({ step: "qa", products: [] });
  });

  /** A step whose whole stream is `body`. */
  const answers = (body: BodyInit | null) =>
    stubFetch(async (url) => (url.endsWith("/health") ? new Response(JSON.stringify({ read_only: false })) : new Response(body)));

  it("takes a whole last event with no blank line after it", async () => {
    answers(`${START}event: done\ndata: {"job":"job-1","step":"qa","products":[]}`);
    await expect(runStep("job-1", "qa", {}, () => {})).resolves.toMatchObject({ step: "qa", products: [] });
  });

  // Audit pack-argus-sightline-054e3fe95e: a `done` cut off mid-JSON was delivered as a string.
  it("says the stream ended without a result when done was cut off, and when there is no body", async () => {
    answers(`${START}event: done\ndata: {"job":"job-1","prod`);
    const seen: string[] = [];
    await expect(runStep("job-1", "qa", {}, (e) => seen.push(e.event))).rejects.toThrow("ended without a result");
    expect(seen).toEqual(["start"]);
    answers(null);
    await expect(runStep("job-1", "qa", {}, () => {})).rejects.toThrow("had no body");
  });

  it("closes the stream when the step fails", async () => {
    let cancelled = false;
    answers(
      new ReadableStream<Uint8Array>({
        start: (controller) => controller.enqueue(new TextEncoder().encode('event: error\ndata: {"message":"no CRS"}\n\n')),
        cancel: () => {
          cancelled = true;
        },
      }),
    );
    await expect(runStep("job-1", "qa", {}, () => {})).rejects.toMatchObject({ name: "StepFailed" });
    expect(cancelled).toBe(true);
  });
});

// Each case gets a fresh module, so an earlier test's `/health` answer can't stand in for this server's.
describe("runStep on a read-only server", () => {
  const requests: { url: string; method: string }[] = [];
  const readOnly = () => {
    requests.length = 0;
    vi.stubGlobal("fetch", async (input: string, init?: RequestInit) => {
      requests.push({ url: String(input), method: init?.method ?? "GET" });
      if (String(input).endsWith("/health")) return new Response(JSON.stringify({ read_only: true }), { status: 200 });
      return new Response("{}", { status: 200 });
    });
  };
  const fresh = async () => {
    vi.resetModules();
    return import("@/lib/surveyApi");
  };

  it("asks /health and refuses before the wire", async () => {
    readOnly();
    const api = await fresh();
    const seen: unknown[] = [];
    await expect(api.runStep("job-1", "qa", {}, (e) => seen.push(e))).rejects.toBeInstanceOf(api.Refused);
    expect(requests.map((r) => r.method)).toEqual(["GET"]);
    expect(requests[0].url).toMatch(/\/health$/);
    expect(seen).toEqual([]);
  });

  // Audit packs pack-argus-sightline-1599bee65c and pack-argus-sightline-ff38bf9d34: a cached read_only
  // stayed stale after the server restarted or ARGUS_SURVEY_ALLOW_PROCESS changed.
  it("asks /health again before each step, even after an earlier getHealth", async () => {
    readOnly();
    const api = await fresh();
    expect((await api.getHealth()).read_only).toBe(true);
    for (const step of api.STEP_IDS) {
      await expect(api.runStep("job-1", step, {}, () => {}), step).rejects.toBeInstanceOf(api.Refused);
    }
    expect(requests.filter((r) => r.method === "GET")).toHaveLength(1 + api.STEP_IDS.length);
    expect(requests.every((r) => r.method === "GET" && /\/health$/.test(r.url))).toBe(true);
  });

  it("runs a step once /health reports the server is no longer read-only", async () => {
    let readOnlyNow = true;
    requests.length = 0;
    vi.stubGlobal("fetch", async (input: string, init?: RequestInit) => {
      requests.push({ url: String(input), method: init?.method ?? "GET" });
      if (String(input).endsWith("/health")) {
        return new Response(JSON.stringify({ read_only: readOnlyNow }), { status: 200 });
      }
      const done = { job: "job-1", step: "qa", result: {}, products: [], warnings: [] };
      return new Response(`event: done\ndata: ${JSON.stringify(done)}\n\n`, {
        status: 200,
        headers: { "Content-Type": "text/event-stream" },
      });
    });
    const api = await fresh();
    expect((await api.getHealth()).read_only).toBe(true);
    await expect(api.runStep("job-1", "qa", {}, () => {})).rejects.toBeInstanceOf(api.Refused);
    readOnlyNow = false;
    await expect(api.runStep("job-1", "qa", {}, () => {})).resolves.toMatchObject({ step: "qa" });
    expect(requests.some((r) => r.method === "POST")).toBe(true);
  });
});
