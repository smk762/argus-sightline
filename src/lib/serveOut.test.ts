import { request } from "node:http";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import type { Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { byteRange, defaultOut, readRange, serveOut } from "../../scripts/serve-out.mjs";

// The static server scripts/demo-e2e.mjs drives the hosted demo against (out/ with HTTP range support).
let dir: string;
let server: Server;
let base: string;

/** A raw request, so the path reaches the server exactly as written (no client-side normalisation). */
function get(path: string, headers: Record<string, string> = {}) {
  return new Promise<{ status: number; headers: Record<string, unknown>; body: string }>((ok, fail) => {
    const u = new URL(base);
    request({ host: u.hostname, port: u.port, path, headers }, (res) => {
      let body = "";
      res.on("data", (c) => (body += c));
      res.on("end", () => ok({ status: res.statusCode ?? 0, headers: res.headers, body }));
    })
      .on("error", fail)
      .end();
  });
}

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "serve-out-"));
  mkdirSync(join(dir, "out", "empty"), { recursive: true });
  mkdirSync(join(dir, "out-old"));
  writeFileSync(join(dir, "out", "index.html"), "home");
  writeFileSync(join(dir, "out", "data.bin"), "0123456789");
  writeFileSync(join(dir, "out", "..notes.html"), "notes");
  writeFileSync(join(dir, "out-old", "secret"), "outside");
  writeFileSync(join(dir, "out", "locked.bin"), "x");
  chmodSync(join(dir, "out", "locked.bin"), 0o000);
  ({ server, base } = await serveOut(join(dir, "out")));
});

afterAll(() => {
  server.close();
  chmodSync(join(dir, "out", "locked.bin"), 0o600);
  rmSync(dir, { recursive: true, force: true });
});

describe("serveOut", () => {
  it("serves a page and a file", async () => {
    expect(await get("/")).toMatchObject({ status: 200, body: "home" });
    expect(await get("/data.bin")).toMatchObject({ status: 200, body: "0123456789" });
  });

  // Audit pack-argus-sightline-6b22fd2b55: a string-prefix check let /x/out-old pass for root /x/out.
  // Audit pack-argus-sightline-aaa84fdfb7: `//data.bin` parsed as a host `data.bin` with path `/`, and got the home page.
  it("reads a request target that starts with several slashes or a backslash as a path, not a host", async () => {
    for (const path of ["//data.bin", "///data.bin", "/\\data.bin"]) {
      expect(await get(path), path).toMatchObject({ status: 200, body: "0123456789" });
    }
    expect((await get("//missing.bin")).status).toBe(404);
  });

  // Audit packs pack-argus-sightline-f4272e300b and pack-argus-sightline-78fd4f08ab: a string-prefix test for ".."
  // refused a file inside out/ whose name starts with two dots.
  it("serves a file whose name starts with two dots, and still refuses a parent", async () => {
    expect(await get("/..notes.html")).toMatchObject({ status: 200, body: "notes" });
    expect((await get("/../out-old/secret")).status).not.toBe(200);
  });

  it("never serves a sibling of the root that shares its prefix", async () => {
    const res = await get("/..%2Fout-old/secret");
    expect(res.status).toBe(403);
    expect(res.body).not.toContain("outside");
  });

  // Audit pack-argus-sightline-881d9e745d: these threw inside the async handler (an unhandled rejection).
  it("answers a bad path, a directory with no index and a missing 404 page instead of crashing", async () => {
    expect((await get("/%E0%A4%A")).status).toBe(400);
    expect((await get("/empty/")).status).toBe(404);
    expect((await get("/nowhere")).status).toBe(404); // out/ has no 404.html
    expect(await get("/")).toMatchObject({ status: 200, body: "home" }); // still up
  });

  // Audit pack-argus-sightline-28a4a700f4: unsatisfiable ranges sent a 206 with a bad Content-Range.
  it("answers ranges with 206, or 416 when none of the range is in the file", async () => {
    expect(await get("/data.bin", { range: "bytes=2-4" })).toMatchObject({ status: 206, body: "234" });
    expect(await get("/data.bin", { range: "bytes=-3" })).toMatchObject({ status: 206, body: "789" });
    const whole = await get("/data.bin", { range: "bytes=-99" });
    expect(whole).toMatchObject({ status: 206, body: "0123456789" });
    expect(whole.headers["content-range"]).toBe("bytes 0-9/10");
    const past = await get("/data.bin", { range: "bytes=10-" });
    expect(past.status).toBe(416);
    expect(past.headers["content-range"]).toBe("bytes */10");
    // Audit pack-argus-sightline-77a7419e3d: RFC 9110 §14.1.2 says to ignore a reversed range and send 200.
    expect(await get("/data.bin", { range: "bytes=5-2" })).toMatchObject({ status: 200, body: "0123456789" });
  });
});

// Audit pack-argus-sightline-5073aff65c: a failed read sent its error message, host path included, to the client.
// Root reads a mode-000 file anyway, so there is nothing to fail there.
it.skipIf(process.getuid?.() === 0)("answers a file it can't read with a bare 500, naming no host path", async () => {
  const res = await get("/locked.bin");
  expect(res.status).toBe(500);
  expect(res.body).toBe("Internal Server Error");
  expect(res.body).not.toContain(dir);
});

// Audit pack-argus-sightline-35ce8ccaff: every range request read the whole file first.
describe("readRange", () => {
  it("reads only the bytes asked for, and no more than the file holds", async () => {
    const file = join(dir, "out", "data.bin");
    expect((await readRange(file, 2, 4)).toString()).toBe("234");
    expect((await readRange(file, 8, 20)).toString()).toBe("89");
  });
});

describe("byteRange", () => {
  it("reads a range, or says it can't be satisfied, or that there is none", () => {
    expect(byteRange("bytes=0-", 10)).toEqual({ start: 0, end: 9 });
    expect(byteRange("bytes=3-100", 10)).toEqual({ start: 3, end: 9 });
    expect(byteRange("bytes=-99", 10)).toEqual({ start: 0, end: 9 });
    for (const h of ["bytes=10-", "bytes=-0"]) expect(byteRange(h, 10), h).toBe("unsatisfiable");
    // Audit pack-argus-sightline-77a7419e3d: reversed ranges are syntactically invalid (RFC 9110 §14.1.2) -> ignore header.
    for (const h of [undefined, "", "bytes=-", "bytes=5-2", "bytes=15-12", "items=0-1", "bytes=0-1,4-5"]) expect(byteRange(h, 10), String(h)).toBeNull();
  });
});

// Audit pack-argus-sightline-a3231cfecf: demo-e2e's default out/ came from a URL's pathname, still percent-encoded.
describe("defaultOut", () => {
  it("is a filesystem path, decoded, beside scripts/", () => {
    expect(defaultOut("file:///home/x/my%20repo/scripts/demo-e2e.mjs")).toBe("/home/x/my repo/out");
    expect(defaultOut()).toMatch(/[\\/]out$/);
  });
});
