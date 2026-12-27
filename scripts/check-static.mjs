// Post-build check for the hosted demo (`make pages`): the export is pure static files.
//
//   - no route handler was exported and no page points at an argus-survey API (:8107)
//   - nothing in it is a symbolic link, which the host would follow past these checks
//   - every page carries the hash-based CSP <meta>, and _headers is there for the host
//   - a recorded HTML file under the tape (the report) has no script and no API reference, and _headers gives the
//     tape its sandboxed policy: the report has no <meta> CSP of its own (scripts/csp.mjs)
//   - the files the browser loads by URL are there: MapLibre's worker and laz-perf's WebAssembly
//   - the tape is in the export, with every file it names (map views, products), and no file is over
//     the host's 25 MiB limit
//
//   node scripts/check-static.mjs [outDir]   (run by `npm run build:pages`)
// Adapted from argus-cull's.
import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { sameOriginTape } from "./csp.mjs";

/**
 * What is wrong with the tape in the export at `out`: tape.json, and every file it names (map views, their images,
 * products), plus a page per job. Each problem is reported, never thrown, so one bad entry can't hide the rest.
 */
export function tapeProblems(out, tapeDir) {
  const problems = [];
  const tapeJson = join(out, tapeDir, "tape.json");
  if (!existsSync(tapeJson)) return [`no tape at ${tapeJson}`];
  const read = (rel) => {
    try {
      return JSON.parse(readFileSync(join(out, tapeDir, rel), "utf8"));
    } catch (e) {
      problems.push(`${rel} is not valid JSON (${e.message})`);
      return null;
    }
  };
  const tape = read("tape.json");
  // Valid JSON that isn't an object (`null`, `0`, `[]`) is a broken tape too, not a clean one with nothing to check.
  if (typeof tape !== "object" || tape === null || Array.isArray(tape)) return problems.length ? problems : ["tape.json is not an object"];
  const need = (rel) => {
    const there = existsSync(join(out, tapeDir, rel));
    if (!there) problems.push(`tape file missing: ${rel}`);
    return there;
  };
  for (const f of ["health.json", "doctor.json", "inputs.json", "jobs.json", tape.provenance ?? "PROVENANCE.md"]) need(f);
  if (!tape.views) problems.push("tape.json has no views");
  for (const [job, kinds] of Object.entries(tape.views ?? {})) {
    need(`jobs/${job}/job.json`);
    for (const kind of kinds) {
      const rel = `jobs/${job}/web/${kind}.json`;
      if (!need(rel)) continue;
      const view = read(rel);
      if (view?.url) need(view.url);
    }
    if (!existsSync(join(out, "jobs", job, "index.html"))) problems.push(`no page exported for job ${job}`);
  }
  if (!tape.products) problems.push("tape.json has no products");
  for (const products of Object.values(tape.products ?? {})) for (const rel of Object.values(products)) need(rel);
  return problems;
}

/**
 * What is wrong with the exported page `file` (under `out`), whose HTML is `html`: no CSP <meta>, or a reference to a
 * live argus-survey API. The imported survey docs (out/docs/…) name the API's port in their prose ("serve on :8107"),
 * so there only an href or src that points at it counts; anywhere else, out/docs.html included, any mention does.
 */
export function pageProblems(out, file, html) {
  const problems = [];
  if (!html.includes('http-equiv="Content-Security-Policy"')) problems.push(`${file} has no CSP <meta>`);
  const inDocs = relative(out, file).startsWith("docs" + sep);
  // Any quoting: href="…", href='…' or a bare href=… all link.
  const port = inDocs ? /(?:href|src)\s*=\s*["']?[^"'\s>]*:8107/i : /:8107|localhost/;
  if (port.test(html)) problems.push(`${file} references a live argus-survey API`);
  return problems;
}

/**
 * What is wrong with the recorded HTML file `file` under the tape, whose HTML is `html`: a script, or a reference to a
 * live argus-survey API. It carries no CSP <meta>; _headers sandboxes it instead (`tapeHeaderProblems`).
 */
export function tapePageProblems(file, html) {
  const problems = [];
  if (/<script\b/i.test(html)) problems.push(`${file} is under the tape and has a <script>`);
  if (/:8107|localhost/.test(html)) problems.push(`${file} references a live argus-survey API`);
  return problems;
}

/** What is wrong with `_headers` (text `headers`) for the tape at `tapeDir`: no sandboxed, script-free policy for it. */
export function tapeHeaderProblems(headers, tapeDir) {
  const block = headers.split(/\n(?=\S)/).find((b) => b.startsWith(`/${tapeDir}/*\n`)) ?? "";
  const csp = /^\s+Content-Security-Policy:\s*(.*)$/m.exec(block)?.[1] ?? "";
  const ok = /(^|;\s*)default-src 'none'(;|$)/.test(csp) && /(^|;\s*)sandbox(;|$)/.test(csp) && !/script-src/.test(csp);
  return ok ? [] : [`_headers gives /${tapeDir}/* no sandboxed default-src 'none' policy`];
}

/**
 * Every entry under `out`, as `{files, links}`: the regular files, and the symbolic links. A link is a problem in
 * itself. The host follows it, but a check that walks real files never sees what it serves: a linked page would
 * skip the CSP check, a linked file the size limit.
 */
export function exportEntries(out) {
  const entries = readdirSync(out, { withFileTypes: true, recursive: true });
  const path = (e) => join(e.parentPath, e.name);
  return { files: entries.filter((e) => e.isFile()).map(path), links: entries.filter((e) => e.isSymbolicLink()).map(path) };
}

function main() {
  const out = process.argv[2] ?? "out";
  const tapeDir = sameOriginTape(process.env.NEXT_PUBLIC_SIGHTLINE_TAPE_URL).replace(/^\/+|\/+$/g, "");
  const MAX_FILE = 25 * 1024 * 1024;
  const MAX_FILES = 20000;
  const problems = [];
  const { files, links } = exportEntries(out);
  const inTape = (f) => relative(out, f).startsWith(tapeDir + sep);
  const html = files.filter((f) => f.endsWith(".html"));
  const pages = html.filter((f) => !inTape(f));

  for (const f of links) problems.push(`${f} is a symbolic link: the host follows it, so these checks can't vouch for what it serves`);
  if (files.length > MAX_FILES) problems.push(`${files.length} files: more than the host's ${MAX_FILES}`);
  for (const f of files) if (statSync(f).size > MAX_FILE) problems.push(`${f} is over 25 MiB`);
  if (existsSync(join(out, "api"))) problems.push("out/api exists: an API route was exported");
  if (!existsSync(join(out, "_headers"))) problems.push("no _headers file");
  else problems.push(...tapeHeaderProblems(readFileSync(join(out, "_headers"), "utf8"), tapeDir));
  // Copied into public/ by postinstall (scripts/copy-wasm.mjs); without them the map or the 3D view is blank.
  for (const f of ["maplibre-gl-worker.mjs", "laz-perf.wasm"]) if (!existsSync(join(out, f))) problems.push(`no ${f} (npm postinstall)`);
  for (const file of pages) problems.push(...pageProblems(out, file, readFileSync(file, "utf8")));
  for (const file of html.filter(inTape)) problems.push(...tapePageProblems(file, readFileSync(file, "utf8")));
  problems.push(...tapeProblems(out, tapeDir));
  if (problems.length) {
    console.error(`check-static: ${problems.length} problem(s)\n  ${problems.join("\n  ")}`);
    process.exit(1);
  }
  console.log(`check-static: ${files.length} files, pure static, CSP on every page, tape in ${tapeDir}/`);
}

// Run only when node was asked to run this file. Real paths on both sides: import.meta.url has symlinks resolved
// and argv[1] does not, so through a symlinked checkout a plain compare skips main() and exits 0, a silent pass.
if (process.argv[1] && fileURLToPath(import.meta.url) === realpathSync(process.argv[1])) main();
