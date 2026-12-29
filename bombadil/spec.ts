// Bombadil specification for the hosted demo's static export (`npm run build:pages`: the recorded tape, no
// argus-survey). argus-ci's reusable bombadil.yml runs it on every PR (.github/workflows/ci.yml, job `bombadil`):
// Bombadil drives a browser around out/ at random and checks every property below in each state it reaches.
//
// Locally, after `npm run build:pages`, serve out/ on :4173 and run:
//
//   python3 -m http.server 4173 --bind 127.0.0.1 --directory out &
//   docker run --rm --network host -v "$PWD":/w -w /w antithesishq/bombadil:0.7.10 \
//     browser test --headless --no-sandbox --instrument-javascript files --time-limit 3m \
//     --output-path /w/bombadil-output http://127.0.0.1:4173/ bombadil/spec.ts
//
// `--instrument-javascript files` matters: instrumenting an inline script changes its bytes, and the export's CSP
// allows inline scripts by hash. Only point this at the static demo: random clicks press any button a live API offers.
//
// Extractors run inside the page, so each one is self-contained (no module-scope helpers) and returns JSON.

import { always } from "@antithesishq/bombadil";
import { extract } from "@antithesishq/bombadil/browser";

// Uncaught exceptions, unhandled rejections and HTTP 4xx/5xx. Console errors have their own property below.
export {
  noHttpErrorCodes,
  noUncaughtExceptions,
  noUnhandledPromiseRejections,
} from "@antithesishq/bombadil/browser/defaults/properties";
export { defaultActions } from "@antithesishq/bombadil/browser/defaults";

/**
 * The default `noConsoleErrors` (which covers CSP violation reports), with one exemption: where the browser has no
 * WebGL2, as CI's headless Chrome on a GPU-less runner, the map and the 3D view say so on the console. Those reports
 * are left out there, and only there.
 */
const consoleErrors = extract((state) => {
  const w = state.window as Window & { __webgl2?: boolean };
  if (w.__webgl2 === undefined) {
    const gl = state.document.createElement("canvas").getContext("webgl2");
    w.__webgl2 = !!gl;
    // Browsers cap live contexts and drop the oldest, so this probe gives its own back.
    gl?.getExtension("WEBGL_lose_context")?.loseContext();
  }
  return state.console
    .filter((e) => e.level === "error")
    .map((e) => e.args.map((a) => (typeof a === "string" ? a : JSON.stringify(a))).join(" "))
    .filter((text) => w.__webgl2 || !/WebGL2 is required|(creating|create) (a )?WebGL context/i.test(text));
});

/** The workspace: the step rail, the selected step's panel, the progress ring, the datum chips. */
const workspace = extract((state) => {
  const doc = state.document;
  const rail = doc.querySelector('nav[aria-label="Survey steps"]');
  if (!rail) return null;
  const running = !!doc.querySelector(".sweep");
  const panel = doc.querySelector("main aside");
  const title = panel?.querySelector("h2")?.textContent ?? null;
  const steps = Array.from(rail.querySelectorAll("button")).map((b) => {
    const marks = Array.from(b.querySelectorAll('[aria-label="done"],[aria-label="ready"],[aria-label="blocked"],.pulse'));
    return {
      label: b.textContent?.replace("✓", "").trim() ?? "",
      // A step being run shows a pulsing dot in place of its status, only while the progress sweep is up.
      marks: marks.map((m) => m.getAttribute("aria-label") ?? (running ? "running" : "pulse with nothing running")),
      // A blocked step's button title is why it is blocked (StepRail.tsx).
      why: b.title,
    };
  });
  const selected = steps.find((s) => s.label === title) ?? null;
  const panelText = panel?.textContent ?? "";

  // Whether the job's datum is assumed, read from the recording itself rather than from anything the UI renders.
  // Fetched once per document (a synchronous request fails while the page is navigating); null until it arrives.
  const w = state.window as Window & { __assumed?: Record<string, boolean | null> };
  const job = /^\/jobs\/([^/]+)/.exec(w.location.pathname)?.[1] ?? "";
  const known = (w.__assumed ??= {});
  if (job && !(job in known)) {
    known[job] = null;
    w.fetch(`/data-tape/jobs/${job}/job.json`)
      .then((r) => r.json())
      .then((j) => (known[job] = !!j.crs?.vertical_assumed))
      .catch(() => delete known[job]);
  }
  // The vertical datum chip is the one marked "V"; the header's and the side panel's copies are both read.
  const vertical = Array.from(doc.querySelectorAll("span > span:first-child"))
    .filter((s) => s.textContent === "V")
    .map((s) => s.parentElement?.textContent ?? "");

  const ringText = /(\S+) % of the core path/.exec(rail.textContent ?? "")?.[1] ?? null;
  const arc = rail.querySelector("circle[stroke-dasharray]")?.getAttribute("stroke-dasharray")?.split(" ").map(Number);
  return {
    steps,
    selected,
    // The panel says why: the step's own reason, or in the demo why the recording does not have it.
    selectedSaysWhy:
      !!selected &&
      ((selected.why.trim().length > 0 && panelText.includes(selected.why)) || panelText.includes("Not in this demo")),
    assumed: known[job],
    vertical,
    percent: ringText === null ? null : Number(ringText),
    arcFraction: arc ? arc[0] / arc[1] : null,
  };
});

const page = extract((state) => {
  const doc = state.document;
  const here = state.window.location;
  const docs = here.pathname.startsWith("/docs/survey");
  return {
    // The imported survey docs are prose and code, where "null" is a word; everywhere else it is a leaked value.
    leaked: docs ? null : (/\b(undefined|NaN|null)\b.{0,40}/.exec(doc.body?.innerText ?? "")?.[0] ?? null),
    currentInStrip: doc.querySelectorAll('.dh-strip a[aria-current="page"]').length,
    badLinks: docs
      ? Array.from(doc.querySelectorAll<HTMLAnchorElement>("a[href]"))
          // An in-page or same-origin link resolves to the page's own http(s) URL, so one protocol test covers all four.
          .filter((a) => !["http:", "https:", "mailto:"].includes(a.protocol))
          .map((a) => a.getAttribute("href") ?? "")
      : [],
    foreignImages: docs
      ? Array.from(doc.images)
          .filter((i) => {
            const url = new URL(i.src, here.href);
            return !["data:", "blob:"].includes(url.protocol) && url.origin !== here.origin;
          })
          .map((i) => i.src)
      : [],
  };
});

/**
 * What the page has sent. The first state of each document wraps fetch, XHR and sendBeacon, so every request a click
 * causes afterwards is seen with its method. Resource timing lists what was loaded, including before the wrap.
 */
const network = extract((state) => {
  const w = state.window as Window & typeof globalThis & { __writes?: string[] };
  if (!w.__writes) {
    const writes: string[] = (w.__writes = []);
    const note = (method: string, url: string) => {
      const m = method.toUpperCase();
      if (m !== "GET" && m !== "HEAD") writes.push(`${m} ${url}`);
    };
    w.performance.setResourceTimingBufferSize(10000);
    // Clicks on two kinds of link are not followed. One that opens a new tab (the report, a product) leaves this tab in
    // the background, where every later action waits out a 10 s timeout. One off the origin (the family strip) would
    // have Bombadil clicking around, and judging, another site.
    w.document.addEventListener(
      "click",
      (event) => {
        const link = (event.target as Element).closest?.("a[href]") as HTMLAnchorElement | null;
        if (link && (link.target === "_blank" || link.origin !== w.location.origin)) event.preventDefault();
      },
      true,
    );
    const send = w.fetch;
    w.fetch = (input, init) => {
      const request = input instanceof w.Request ? input : null;
      note(init?.method ?? request?.method ?? "GET", request?.url ?? String(input));
      return send.call(w, input, init);
    };
    const open = w.XMLHttpRequest.prototype.open;
    w.XMLHttpRequest.prototype.open = function (this: XMLHttpRequest, ...args: unknown[]) {
      note(String(args[0]), String(args[1]));
      return Reflect.apply(open, this, args);
    };
    const beacon = w.navigator.sendBeacon.bind(w.navigator);
    w.navigator.sendBeacon = (url, data) => {
      note("POST", String(url));
      return beacon(url, data);
    };
  }
  return {
    writes: w.__writes.slice(0, 10),
    foreign: w.performance
      .getEntriesByType("resource")
      .map((e) => e.name)
      .filter((n) => /^(https?|wss?):/.test(n) && new URL(n).origin !== w.location.origin)
      .slice(0, 10),
  };
});

export const noConsoleErrors = always(() => consoleErrors.current.length === 0);

// Every step in the rail shows exactly one status: done, ready or blocked (or, while it runs, the pulsing dot).
export const oneStatusPerStep = always(
  () =>
    !workspace.current ||
    (workspace.current.steps.length > 0 &&
      workspace.current.steps.every((s) => s.marks.length === 1 && s.marks[0] !== "pulse with nothing running")),
);

// Selecting a blocked step says why. The recorded job has no blocked step today, so this guards a re-recording.
export const blockedStepSaysWhy = always(
  () => !workspace.current || (!!workspace.current.selected && (workspace.current.selected.marks[0] !== "blocked" || workspace.current.selectedSaysWhy)),
);

// INVARIANTS.md: an assumed vertical datum is said to be, on every vertical datum chip.
export const assumedDatumSaysSo = always(
  () => !workspace.current?.assumed || (workspace.current.vertical.length > 0 && workspace.current.vertical.every((t) => t.includes("ASSUMED"))),
);

export const noLeakedValue = always(() => page.current.leaked === null);

// The progress ring, both its number and the arc drawn.
export const progressWithinBounds = always(() => {
  const ws = workspace.current;
  if (!ws) return true;
  return ws.percent !== null && ws.percent >= 0 && ws.percent <= 100 && ws.arcFraction !== null && ws.arcFraction >= 0 && ws.arcFraction <= 1;
});

export const oneCurrentPageInStrip = always(() => page.current.currentInStrip <= 1);

export const nothingLeavesTheOrigin = always(() => network.current.foreign.length === 0);

// The demo replays a recording: nothing is POSTed, to a processing route or anywhere else.
export const nothingIsPosted = always(() => network.current.writes.length === 0);

export const docsLinksAreSafe = always(() => page.current.badLinks.length === 0);

export const docsImagesAreSameOrigin = always(() => page.current.foreignImages.length === 0);
