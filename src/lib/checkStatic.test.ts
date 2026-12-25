import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { pageProblems, tapeHeaderProblems, tapePageProblems, tapeProblems } from "../../scripts/check-static.mjs";
import { headers } from "../../scripts/csp.mjs";

const TAPE = "data-tape";
// Empty until a test builds an export: the pageProblems tests never do.
let out = "";

function put(rel: string, body = "{}") {
  const file = join(out, rel);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, body);
}

/** An export with a complete tape for job `j` (one view, one product), so a test can break one thing at a time. */
function exportWithTape(tape: unknown = { views: { j: ["dtm"] }, products: { j: { dtm: "jobs/j/products/dtm.tif" } } }) {
  out = mkdtempSync(join(tmpdir(), "check-static-"));
  for (const f of ["health.json", "doctor.json", "inputs.json", "jobs.json", "PROVENANCE.md", "jobs/j/job.json"]) put(`${TAPE}/${f}`);
  put(`${TAPE}/jobs/j/web/dtm.json`, JSON.stringify({ url: "jobs/j/web/dtm.png" }));
  put(`${TAPE}/jobs/j/web/dtm.png`, "");
  put(`${TAPE}/jobs/j/products/dtm.tif`, "");
  put("jobs/j/index.html", "");
  put(`${TAPE}/tape.json`, typeof tape === "string" ? tape : JSON.stringify(tape));
}

/** The files every export has beside its pages: _headers as scripts/csp.mjs writes it, MapLibre's worker, laz-perf. */
function siteFiles() {
  put("_headers", headers(`/${TAPE}`));
  for (const f of ["maplibre-gl-worker.mjs", "laz-perf.wasm"]) put(f, "");
}

afterEach(() => {
  if (out) rmSync(out, { recursive: true, force: true });
  out = "";
});

describe("tapeProblems", () => {
  it("passes a complete tape", () => {
    exportWithTape();
    expect(tapeProblems(out, TAPE)).toEqual([]);
  });

  // Audit pack-argus-sightline-1a5ea169b6: a named view that wasn't exported crashed the checker (ENOENT).
  it("reports a missing view file and keeps checking the rest", () => {
    exportWithTape();
    rmSync(join(out, TAPE, "jobs/j/web/dtm.json"));
    rmSync(join(out, TAPE, "jobs/j/products/dtm.tif"));
    expect(tapeProblems(out, TAPE)).toEqual(["tape file missing: jobs/j/web/dtm.json", "tape file missing: jobs/j/products/dtm.tif"]);
  });

  it("reports a view file that isn't JSON", () => {
    exportWithTape();
    put(`${TAPE}/jobs/j/web/dtm.json`, "not json");
    expect(tapeProblems(out, TAPE)).toEqual([expect.stringMatching(/^jobs\/j\/web\/dtm\.json is not valid JSON/)]);
  });

  // Audit pack-argus-sightline-05e510e34b: a tape without `views` or `products`, or not JSON at all, threw.
  it("reports a tape with no views or products, or that isn't JSON, instead of throwing", () => {
    exportWithTape({});
    expect(tapeProblems(out, TAPE)).toEqual(["tape.json has no views", "tape.json has no products"]);
    rmSync(out, { recursive: true, force: true });
    exportWithTape("{ truncated");
    expect(tapeProblems(out, TAPE)).toEqual([expect.stringMatching(/^tape\.json is not valid JSON/)]);
  });

  // Audit pack-argus-sightline-6ac413d0bf: valid JSON that isn't an object (`null`) returned no problems at all.
  it.each(["null", "0", "false", '""', "[]"])("reports a tape.json of %s as not an object", (body) => {
    exportWithTape(body);
    expect(tapeProblems(out, TAPE)).toEqual(["tape.json is not an object"]);
  });

  it("reports a missing tape", () => {
    exportWithTape();
    rmSync(join(out, TAPE, "tape.json"));
    expect(tapeProblems(out, TAPE)).toEqual([`no tape at ${join(out, TAPE, "tape.json")}`]);
  });
});

describe("pageProblems", () => {
  const CSP = '<meta http-equiv="Content-Security-Policy" content="x">';
  const root = join(tmpdir(), "out");
  const page = (rel: string, body: string) => pageProblems(root, join(root, rel), CSP + body);

  it("lets the imported docs mention the API's port in prose, but not link to it", () => {
    expect(page("docs/survey/runbook.html", "<p>serve on :8107</p>")).toEqual([]);
    expect(page("docs/survey/runbook.html", '<a href="http://localhost:8107/x">')).toHaveLength(1);
  });

  // Audit pack-argus-sightline-e1aca8cabd: only href="…" counted, so href='…' or a bare href=… slipped through.
  it("catches a docs link to the API's port however the attribute is quoted", () => {
    for (const a of ["<a href='http://localhost:8107/x'>", "<a href=http://localhost:8107/x>", '<img SRC = "http://h:8107/i.png">']) {
      expect(page("docs/survey/runbook.html", a), a).toHaveLength(1);
    }
  });

  // Audit pack-argus-sightline-e110ba6b5a: out/docs.html and out/docs-foo/ matched the out/docs prefix.
  it("holds a sibling of the docs directory to the strict check", () => {
    for (const rel of ["docs.html", "docs-foo/index.html", "index.html"]) {
      expect(page(rel, '<script>fetch("http://localhost:8107/x")</script>'), rel).toEqual([
        `${join(root, rel)} references a live argus-survey API`,
      ]);
    }
  });

  it("reports a page without a CSP <meta>", () => {
    expect(pageProblems(root, join(root, "index.html"), "<p>hi</p>")).toEqual([`${join(root, "index.html")} has no CSP <meta>`]);
  });
});

// Audit pack-argus-sightline-27aebab180: HTML under the tape skipped every page check.
describe("the tape's recorded HTML", () => {
  it("may carry no script and no API reference", () => {
    expect(tapePageProblems("r.html", "<style>p{}</style><p>report</p>")).toEqual([]);
    expect(tapePageProblems("r.html", "<p>x</p><SCRIPT>a()</SCRIPT>")).toEqual(["r.html is under the tape and has a <script>"]);
    expect(tapePageProblems("r.html", '<img src="http://localhost:8107/x">')).toEqual(["r.html references a live argus-survey API"]);
  });

  it("is sandboxed by _headers, with no script allowed", () => {
    expect(tapeHeaderProblems(headers("/data-tape"), "data-tape")).toEqual([]);
    expect(tapeHeaderProblems(headers("/data-tape"), "other-tape")).toHaveLength(1);
    expect(tapeHeaderProblems("", "data-tape")).toHaveLength(1);
    const lax = headers("/data-tape").replace("; sandbox", "; script-src 'self'");
    expect(tapeHeaderProblems(lax, "data-tape")).toHaveLength(1);
  });
});

describe("check-static (the CLI)", () => {
  const CSP = '<meta http-equiv="Content-Security-Policy" content="x">';
  const run = () => {
    try {
      execFileSync(process.execPath, ["scripts/check-static.mjs", out], { encoding: "utf8", stdio: "pipe", env: { ...process.env, NEXT_PUBLIC_SIGHTLINE_TAPE_URL: "" } });
      return { code: 0, stderr: "" };
    } catch (e) {
      const err = e as { status: number; stderr: string };
      return { code: err.status, stderr: err.stderr };
    }
  };

  // Audit pack-argus-sightline-e110ba6b5a: out/docs.html matched the out/docs prefix and got the docs' lax check.
  it("passes a clean export and fails a sibling of out/docs/ that calls the API", () => {
    exportWithTape();
    siteFiles();
    put("jobs/j/index.html", CSP);
    put("docs/survey/runbook.html", `${CSP}<p>serve on :8107</p>`);
    expect(run()).toEqual({ code: 0, stderr: "" });
    put("docs.html", `${CSP}<script>fetch("http://localhost:8107/x")</script>`);
    const { code, stderr } = run();
    expect(code).toBe(1);
    expect(stderr).toContain(`${join(out, "docs.html")} references a live argus-survey API`);
  });

  it("fails a script in the tape's recorded HTML and a _headers that doesn't sandbox the tape", () => {
    exportWithTape();
    siteFiles();
    put("jobs/j/index.html", CSP);
    put(`${TAPE}/jobs/j/products/report.html`, "<p>report</p>");
    expect(run()).toEqual({ code: 0, stderr: "" });
    put(`${TAPE}/jobs/j/products/report.html`, "<p>report</p><script>a()</script>");
    put("_headers", "/*\n  X-Frame-Options: DENY\n");
    const { code, stderr } = run();
    expect(code).toBe(1);
    expect(stderr).toContain(`${join(out, TAPE, "jobs/j/products/report.html")} is under the tape and has a <script>`);
    expect(stderr).toContain(`_headers gives /${TAPE}/* no sandboxed default-src 'none' policy`);
  });

  // Audit pack-argus-sightline-d4a4630922: the walk kept only regular files, so a linked page or directory skipped every
  // check while the host still served it.
  it("fails an export that holds a symbolic link, to a page or a directory", () => {
    exportWithTape();
    siteFiles();
    put("jobs/j/index.html", CSP);
    const outside = mkdtempSync(join(tmpdir(), "check-static-outside-"));
    try {
      writeFileSync(join(outside, "page.html"), '<script>fetch("http://localhost:8107/x")</script>');
      symlinkSync(join(outside, "page.html"), join(out, "linked.html"));
      symlinkSync(outside, join(out, "linked-dir"));
      const { code, stderr } = run();
      expect(code).toBe(1);
      expect(stderr).toContain(`${join(out, "linked.html")} is a symbolic link`);
      expect(stderr).toContain(`${join(out, "linked-dir")} is a symbolic link`);
    } finally {
      rmSync(outside, { recursive: true, force: true });
    }
  });
});
