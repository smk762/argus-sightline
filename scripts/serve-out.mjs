// A static server for the hosted demo's export (out/), as the static host serves it: trailing-slash pages, a
// 404 page, and HTTP Range, which the 3D view needs (copc.js reads the COPC by range). Used by demo-e2e.mjs.
import { createServer } from "node:http";
import { open, readFile, stat } from "node:fs/promises";
import { extname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

/** The repo's out/ beside `scripts/`, as a filesystem path (a URL's pathname stays percent-encoded: `my%20repo`). */
export const defaultOut = (moduleUrl = import.meta.url) => fileURLToPath(new URL("../out", moduleUrl));

const TYPES = {
  ".html": "text/html", ".css": "text/css", ".js": "text/javascript", ".mjs": "text/javascript", ".json": "application/json", ".svg": "image/svg+xml",
  ".png": "image/png", ".ico": "image/x-icon", ".wasm": "application/wasm", ".woff2": "font/woff2", ".txt": "text/plain",
  ".webmanifest": "application/manifest+json", ".md": "text/markdown",
};

/**
 * One `bytes=` range against a file of `length` bytes: `{start, end}` (inclusive), `"unsatisfiable"` when none of it
 * is in the file (answer 416), or `null` when there is no single range to honour (answer with the whole file).
 */
export function byteRange(header, length) {
  const m = /^bytes=(\d*)-(\d*)$/.exec(header ?? "");
  if (!m || (m[1] === "" && m[2] === "")) return null;
  if (m[1] === "") {
    const suffix = Number(m[2]);
    return suffix === 0 || length === 0 ? "unsatisfiable" : { start: Math.max(0, length - suffix), end: length - 1 };
  }
  const start = Number(m[1]);
  // RFC 9110 §14.1.2: a byte range with last-pos < first-pos is invalid, so ignore the header.
  if (m[2] !== "" && Number(m[2]) < start) return null;
  if (start >= length) return "unsatisfiable";
  const end = m[2] === "" ? length - 1 : Math.min(Number(m[2]), length - 1);
  return { start, end };
}

/** Bytes `start` to `end` (inclusive) of `file`, read on their own: copc.js reads a large COPC in many small ranges. */
export async function readRange(file, start, end) {
  const handle = await open(file);
  try {
    const buf = Buffer.alloc(end - start + 1);
    const { bytesRead } = await handle.read(buf, 0, buf.length, start);
    return buf.subarray(0, bytesRead);
  } finally {
    await handle.close();
  }
}

/**
 * `path` under `root`, or null when it leaves it. Compared by path segment, so `/x/out-old` is not in `/x/out`, and
 * a name that only starts with two dots (`..notes.html`) is inside.
 */
function within(root, path) {
  const file = join(root, path);
  const rel = relative(root, file);
  return rel === ".." || rel.startsWith(`..${sep}`) || isAbsolute(rel) ? null : file;
}

async function isFile(file) {
  try {
    return (await stat(file)).isFile();
  } catch {
    return false;
  }
}

/** The file a URL path names: itself, its index.html, or `<path>.html`; null when none exists. */
async function lookup(file) {
  for (const f of [file, join(file, "index.html"), `${file}.html`]) if (await isFile(f)) return f;
  return null;
}

/** Serves `dir` on 127.0.0.1 at a free port. A request that fails is answered (400, 403, 404, 500), never thrown. */
export async function serveOut(dir) {
  const root = resolve(dir);
  const server = createServer(async (req, res) => {
    try {
      let path;
      try {
        // Only the path: as a URL, `//data.bin` (or `/\data.bin`, read the same way) names a host `data.bin` and the
        // path `/`, so the home page would be served for it.
        path = decodeURIComponent(new URL(req.url.replace(/^[/\\]+/, "/"), "http://x").pathname);
      } catch {
        return res.writeHead(400).end();
      }
      const file = within(root, path);
      if (!file) return res.writeHead(403).end();
      let found = await lookup(file);
      if (!found) {
        res.statusCode = 404;
        found = await lookup(join(root, "404.html"));
        if (!found) return res.end("Not found");
      }
      const { size } = await stat(found);
      const range = res.statusCode === 200 ? byteRange(req.headers.range, size) : null;
      if (range === "unsatisfiable") return res.writeHead(416, { "Content-Range": `bytes */${size}`, "Accept-Ranges": "bytes" }).end();
      // Read before the first header, so a file that can't be read is a 500, not a half-sent 200.
      const body = range ? await readRange(found, range.start, range.end) : await readFile(found);
      res.setHeader("Content-Type", TYPES[extname(found)] ?? "application/octet-stream");
      res.setHeader("Accept-Ranges", "bytes");
      if (range) {
        res.writeHead(206, { "Content-Range": `bytes ${range.start}-${range.end}/${size}`, "Content-Length": body.length });
      }
      res.end(body);
    } catch (e) {
      // The error names host paths: log it here, and tell the client only that it failed.
      console.error(`serve-out: ${req.url}: ${e?.message ?? e}`);
      if (!res.headersSent) res.writeHead(500, { "Content-Type": "text/plain" });
      res.end("Internal Server Error");
    }
  });
  await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
  return { server, base: `http://127.0.0.1:${server.address().port}` };
}
