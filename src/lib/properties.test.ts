// Generated-input tests (fast-check, #107): rules that hold for every input, beside the examples in each module's own
// test. CI uses a fixed seed, so a run never fails by chance; locally the seed is random. For a long hunt:
// FC_RUNS=20000 npx vitest run src/lib/properties.test.ts. When one fails, add the example it prints to that
// property's `examples` (or the module's own test) with the fix, so every later run rechecks it. fc.assert is async:
// without the await a failing property would not fail its test.
import * as fc from "fast-check";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { JobSidecar } from "@/lib/generated/survey";
import { reingestSeed } from "@/lib/reingest";
import { sanitizeAttribution } from "@/lib/runtimeConfig";
import { splitSse, type SseMessage } from "@/lib/sse";
import { DOC_PAGES, DOCS_ROOT, resolveDocImage, resolveDocLink, SURVEY } from "@/lib/surveyDocs";
import { coreProgress, nextStep, STEPS, stepState } from "@/lib/workflow";
import { byteRange } from "../../scripts/serve-out.mjs";

const RUNS = Number(process.env.FC_RUNS ?? 500);
vi.setConfig({ testTimeout: Math.max(5000, RUNS) }); // a long hunt gets longer than vitest's 5 s
fc.configureGlobal({
  numRuns: RUNS,
  ...(process.env.CI ? { seed: 107 } : {}),
});

/** Strings built from the pieces a parser cares about, mixed with arbitrary text. */
const soup = (...pieces: string[]) =>
  fc.array(fc.oneof({ weight: 4, arbitrary: fc.constantFrom(...pieces) }, { weight: 1, arbitrary: fc.string({ maxLength: 6 }) }), { maxLength: 14 }).map((p) => p.join(""));

describe("splitSse", () => {
  const stream = soup("\n", "\r", "\r\n", "\n\n", "\r\n\r\n", "event: step", "data: {\"a\":1}", "data:", "data: x", ": note", "id: 1");

  it("gives the same messages however the stream is cut into chunks", async () => {
    await fc.assert(
      fc.property(stream, fc.array(fc.nat({ max: 80 }), { maxLength: 8 }), (text, cuts) => {
        const at = [0, ...cuts.map((c) => Math.min(c, text.length)).sort((a, b) => a - b), text.length];
        const messages: SseMessage[] = [];
        let buffer = "";
        for (let i = 1; i < at.length; i++) {
          const out = splitSse(buffer + text.slice(at[i - 1], at[i]));
          messages.push(...out.messages);
          buffer = out.rest;
        }
        expect({ messages, rest: buffer }).toEqual(splitSse(text));
      }),
    );
  });
});

describe("sanitizeAttribution", () => {
  beforeEach(() => void vi.spyOn(console, "warn").mockImplementation(() => {}));
  afterEach(() => void vi.restoreAllMocks());

  const html = soup(
    "<a href=\"https://x.example\">", "<a href='http://x.example/?a=1&b=2' onclick=\"x()\">", "<a href=javascript:x()>", "<a ", "href=", "</a>", "</a >",
    "<", ">", "\"", "'", "&", "&amp;", "&lt;", "<b>", "<img src=x onerror=x()>", "<!--", "https://y.example", " ", "text",
  );
  const LINK = /<a href="([^"<>]*)">|<\/a>/g;

  it("leaves nothing but text and absolute http(s) links", async () => {
    await fc.assert(
      fc.property(html, (input) => {
        const out = sanitizeAttribution(input);
        expect(out.replace(LINK, "")).not.toMatch(/[<>"]/);
        for (const [tag, href] of out.matchAll(LINK)) if (tag !== "</a>") expect(new URL(href).protocol).toMatch(/^https?:$/);
        expect(out.split("<a ").length).toBe(out.split("</a>").length);
      }),
    );
  });

  it("changes nothing the second time", async () => {
    await fc.assert(
      fc.property(html, (input) => {
        const once = sanitizeAttribution(input);
        expect(sanitizeAttribution(once)).toBe(once);
      }),
    );
  });
});

describe("survey doc links", () => {
  const from = fc.constantFrom(...DOC_PAGES.map((p) => p.file));
  const repo = `https://github.com/${SURVEY.repo}`;
  const href = soup(
    "..", "/", "../", "./", "%2e%2e/", ".%2E/", ".\t./", " ", "\u0001", "\\", "docs/", "steps.md", "README.md", "img/", "viewer.png", "#", "?", "//", "javascript:", "data:", "mailto:a@b.example",
    `${repo}/blob/main/`, "https://x.example/", "https://raw.githubusercontent.com/smk762/argus-survey/dev/docs/img/",
  );

  it("go to an anchor, a docs page, survey at the pinned commit, or an http(s)/mailto address, or nowhere", async () => {
    await fc.assert(
      fc.property(href, from, (link, file) => {
        const out = resolveDocLink(link, file);
        if (out === null || out.href === link) {
          // Handed over as written: only an in-page anchor or an address with a safe scheme.
          if (out) expect(link).toMatch(out.external ? /^(https?:|mailto:)/i : /^#/);
          return;
        }
        // Everything else was resolved here. Read it as a browser does, where `%2e%2e` and `\` count too.
        const url = new URL(out.href, "https://sightline.example");
        const base = out.external ? `${repo}/blob/${SURVEY.commit}/` : `https://sightline.example${DOCS_ROOT}`;
        expect(url.href.startsWith(base), `${out.href} leaves ${base}`).toBe(true);
        expect(out.href.split(/[?#]/)[0].split("/")).not.toContain("..");
      }),
    );
  });

  it("show an image only from the docs' own image folder", async () => {
    await fc.assert(
      fc.property(href, from, (src, file) => {
        const out = resolveDocImage(src, file);
        if (out !== null) expect(new URL(out, "https://sightline.example").href).toMatch(new RegExp(`^https://sightline\\.example${DOCS_ROOT}/img/[^/]+$`));
      }),
    );
  });
});

describe("workflow", () => {
  const ids = STEPS.map((s) => s.id);
  const sidecar = fc.option(
    fc.record(
      {
        steps_done: fc.array(fc.constantFrom(...ids, "something-newer")),
        crs: fc.option(fc.record({ height_reference: fc.constantFrom("none", "orthometric", "ellipsoidal", undefined) })),
        products: fc.dictionary(fc.constantFrom("copc", "classified", "dtm", "dsm"), fc.constant({})),
        surfaces: fc.option(fc.constant({})),
      },
      { requiredKeys: [] },
    ),
  ) as fc.Arbitrary<JobSidecar | null>;

  it("says why every blocked step is blocked, suggests only a ready step, and keeps progress within 0 and 1", async () => {
    await fc.assert(
      fc.property(sidecar, (job) => {
        for (const id of ids) {
          const state = stepState(id, job);
          if (state.status === "blocked") expect(state.reason, id).toBeTruthy();
        }
        const next = nextStep(job);
        if (next !== null) expect(stepState(next, job).status).toBe("ready");
        expect(coreProgress(job)).toBeGreaterThanOrEqual(0);
        expect(coreProgress(job)).toBeLessThanOrEqual(1);
      }),
    );
  });
});

describe("reingestSeed", () => {
  const note = fc.option(fc.oneof(fc.string({ minLength: 1 }), fc.constantFrom("--assume-vertical EPSG:5711: no vertical CRS", "--assume-vertical", "--assume-vertical  : x")));
  const crop = fc.oneof(fc.string({ minLength: 1 }), fc.constantFrom("site.geojson (2 polygon(s))", "gone.geojson (1 polygon(s))"));
  const vectors = fc.array(fc.constantFrom("site.geojson", "a/site.geojson", "b/site.geojson", "other.geojson"));

  it("reads back each setting the last ingest used, or lists it as unrecovered", async () => {
    await fc.assert(
      fc.property(note, fc.constantFrom("user", "file"), fc.boolean(), crop, vectors, (assumed, source, cropped, recorded, files) => {
        const job = {
          ingest: { source_crs: { source, definition: "EPSG:7850", vertical_assumed: assumed }, cropped, crop: cropped ? recorded : null },
        } as unknown as JobSidecar;
        const { settings, unrecovered } = reingestSeed(job, files);
        const listed = (what: string) => unrecovered.some((u) => u.startsWith(what));
        expect(listed("assumed vertical datum")).toBe(!!assumed && !settings.assume);
        expect(listed("source CRS override")).toBe(source === "user" && settings.source === undefined);
        expect(listed("crop")).toBe(cropped && settings.crop === undefined);
        if (settings.crop !== undefined) expect(files).toContain(settings.crop);
      }),
    );
  });
});

describe("byteRange", () => {
  const n = fc.oneof(fc.constant(""), fc.nat({ max: 40 }).map(String), fc.array(fc.nat({ max: 9 }), { maxLength: 400 }).map((d) => d.join("")));
  const header = fc.oneof(fc.tuple(n, n).map(([a, b]) => `bytes=${a}-${b}`), soup("bytes=", "-", "0", "9", ",", " "), fc.constant(undefined));

  it("is null, unsatisfiable, or a range within the file", async () => {
    await fc.assert(
      fc.property(header, fc.nat({ max: 30 }), (h, length) => {
        const range = byteRange(h, length);
        if (range === null || range === "unsatisfiable") return;
        const { start, end } = range as { start: number; end: number };
        expect(Number.isInteger(start) && Number.isInteger(end)).toBe(true);
        expect(0 <= start && start <= end && end < length, JSON.stringify({ start, end })).toBe(true);
      }),
    );
  });
});
