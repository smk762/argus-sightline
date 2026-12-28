// scripts/crawl-files.mjs writes the hosted demo's robots.txt and sitemap.xml from the exported pages.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const SCRIPT = fileURLToPath(new URL("../../scripts/crawl-files.mjs", import.meta.url));
const canonical = (url: string) => `<head><link rel="canonical" href="${url}"/></head>`;

let out: string;
beforeEach(() => {
  out = mkdtempSync(join(tmpdir(), "crawl-files-"));
});
afterEach(() => rmSync(out, { recursive: true, force: true }));

function run(pages: Record<string, string>) {
  for (const [name, html] of Object.entries(pages)) {
    mkdirSync(dirname(join(out, name)), { recursive: true });
    writeFileSync(join(out, name), html);
  }
  execFileSync(process.execPath, [SCRIPT, out], { stdio: "pipe" });
}

describe("crawl-files", () => {
  it("lists every page by its canonical link, without the 404 or a noindex page", () => {
    run({
      "index.html": canonical("https://demo.example/"),
      "docs/index.html": canonical("https://demo.example/docs/"),
      "404.html": "<head><title>Not found</title></head>",
      "hidden/index.html": `<meta name="robots" content="noindex"/>${canonical("https://demo.example/hidden/")}`,
    });
    const locs = [...readFileSync(join(out, "sitemap.xml"), "utf8").matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
    expect(locs).toEqual(["https://demo.example/", "https://demo.example/docs/"]);
    expect(readFileSync(join(out, "robots.txt"), "utf8")).toBe(
      "User-agent: *\nAllow: /\n\nSitemap: https://demo.example/sitemap.xml\n",
    );
  });

  it("writes neither file for a build with no site URL", () => {
    run({ "index.html": "<head></head>" });
    expect(existsSync(join(out, "robots.txt"))).toBe(false);
    expect(existsSync(join(out, "sitemap.xml"))).toBe(false);
  });

  it("refuses canonical links on two sites", () => {
    // Audit pack-argus-sightline-026a05bca0: a bare toThrow() also passed on a missing script or a bad fixture.
    let thrown: unknown;
    try {
      run({ "index.html": canonical("https://demo.example/"), "a/index.html": canonical("https://other.example/a/") });
    } catch (err) {
      thrown = err;
    }
    expect(thrown).toBeInstanceOf(Error);
    const e = thrown as Error & { stderr?: Buffer | string };
    expect(`${e.message}\n${e.stderr ?? ""}`).toMatch(/canonical links on more than one site:.*other\.example/);
  });

  // Audit pack-argus-sightline-61e2880d58: robots.txt used origin and dropped the site's base path.
  it("keeps the site's base path in the robots.txt Sitemap directive", () => {
    run({
      "index.html": canonical("https://host.example/argus-sightline/"),
      "docs/index.html": canonical("https://host.example/argus-sightline/docs/"),
    });
    const locs = [...readFileSync(join(out, "sitemap.xml"), "utf8").matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
    expect(locs).toEqual(["https://host.example/argus-sightline/", "https://host.example/argus-sightline/docs/"]);
    expect(readFileSync(join(out, "robots.txt"), "utf8")).toBe(
      "User-agent: *\nAllow: /\n\nSitemap: https://host.example/argus-sightline/sitemap.xml\n",
    );
  });

  it("derives the base path even when the root page is noindex", () => {
    run({
      "index.html": `<meta name="robots" content="noindex"/>${canonical("https://host.example/argus-sightline/")}`,
      "docs/index.html": canonical("https://host.example/argus-sightline/docs/"),
      "jobs/kit/index.html": canonical("https://host.example/argus-sightline/jobs/kit/"),
    });
    expect(readFileSync(join(out, "robots.txt"), "utf8")).toBe(
      "User-agent: *\nAllow: /\n\nSitemap: https://host.example/argus-sightline/sitemap.xml\n",
    );
  });

  // Audit pack-argus-sightline-646c9f6305: only one attribute order and quoting was read.
  it("reads noindex and canonical whatever the attribute order and quoting", () => {
    run({
      "index.html": "<link href='https://demo.example/' data-x=\">\" rel=canonical>",
      "docs/index.html": '<link data-precedence="x" href="https://demo.example/docs/" rel="canonical"/>',
      "a/index.html": `<meta content="noindex, nofollow" name="robots">${canonical("https://demo.example/a/")}`,
      "b/index.html": `<meta name='robots' data-x content='NOINDEX'>${canonical("https://demo.example/b/")}`,
    });
    const locs = [...readFileSync(join(out, "sitemap.xml"), "utf8").matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
    expect(locs).toEqual(["https://demo.example/", "https://demo.example/docs/"]);
  });

  // Audit pack-argus-sightline-ca16b541b8: a raw `&` or `<` in a canonical link made sitemap.xml malformed.
  it("escapes each URL once for XML, however the HTML wrote it", () => {
    run({
      "index.html": canonical("https://demo.example/"),
      "a/index.html": canonical("https://demo.example/a/?x=1&y=<2>"),
      "b/index.html": canonical("https://demo.example/b/?x=1&amp;y=&#x3C;2"),
    });
    const xml = readFileSync(join(out, "sitemap.xml"), "utf8");
    expect(xml).toContain("<loc>https://demo.example/a/?x=1&amp;y=&lt;2&gt;</loc>");
    expect(xml).toContain("<loc>https://demo.example/b/?x=1&amp;y=&lt;2</loc>");
  });
});
