// robots.txt and sitemap.xml for the hosted demo. The sitemap lists the canonical link of every exported page, so it
// can't drift from the pages; the 404 page has none. A build with no site URL has no canonical links and gets neither
// file.
//
//   node scripts/crawl-files.mjs [outDir]   (run by `npm run build:pages`)
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/** Derive the site's base URL (including any sub-path, ending with `/`) from exported page canonical links. @param {Map<string, string>} pages */
function siteBase(pages) {
  const origins = new Set([...pages.values()].map((url) => new URL(url).origin));
  if (origins.size > 1) throw new Error(`canonical links on more than one site: ${[...origins].join(", ")}`);
  const origin = [...origins][0];
  if (pages.has("index.html")) {
    const pathname = new URL(pages.get("index.html")).pathname.replace(/\/index\.html$/, "/");
    return `${origin}${pathname.endsWith("/") ? pathname : `${pathname}/`}`;
  }
  const bases = [...pages.entries()].map(([file, url]) => {
    const urlParts = new URL(url).pathname.replace(/\/index\.html$/, "/").split("/").filter(Boolean);
    const relParts = file.replace(/(^|\/)index\.html$/, "").split("/").filter(Boolean);
    if (
      relParts.length <= urlParts.length &&
      relParts.every((part, i) => urlParts[urlParts.length - relParts.length + i] === part)
    ) {
      return urlParts.slice(0, urlParts.length - relParts.length);
    }
    return urlParts;
  });
  let prefix = bases[0];
  for (const parts of bases.slice(1)) {
    let i = 0;
    while (i < prefix.length && i < parts.length && prefix[i] === parts[i]) i++;
    prefix = prefix.slice(0, i);
  }
  return prefix.length ? `${origin}/${prefix.join("/")}/` : `${origin}/`;
}

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const decode = (/** @type {string} */ text) =>
  text.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(amp|lt|gt|quot|apos));/gi, (_, hex, dec, name) =>
    name ? ENTITIES[name.toLowerCase()] : String.fromCodePoint(parseInt(hex ?? dec, hex ? 16 : 10)),
  );
const escapeXml = (/** @type {string} */ text) => text.replace(/[&<>]/g, (c) => `&${c === "&" ? "amp" : c === "<" ? "lt" : "gt"};`);

/** The attributes of each `<name>` tag in `html`, in any order and quoting, entities decoded. */
function tags(/** @type {string} */ html, /** @type {string} */ name) {
  const found = [...html.matchAll(/<(meta|link)\s((?:"[^"]*"|'[^']*'|[^'">])*)>/gi)].filter((m) => m[1].toLowerCase() === name);
  return found.map(([, , attrs]) =>
    Object.fromEntries(
      [...attrs.matchAll(/([^\s"'=<>/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g)].map(([, key, a, b, c]) => [
        key.toLowerCase(),
        decode(a ?? b ?? c ?? ""),
      ]),
    ),
  );
}

const out = process.argv[2] ?? "out";
const pages = new Map();
const urls = new Set();
for (const name of readdirSync(out, { recursive: true })) {
  if (!name.endsWith(".html")) continue;
  const html = readFileSync(join(out, name), "utf8");
  if (tags(html, "meta").some((t) => t.name?.toLowerCase() === "robots" && /noindex/i.test(t.content ?? ""))) continue;
  const url = tags(html, "link").find((t) => t.rel?.toLowerCase() === "canonical")?.href;
  if (url) {
    pages.set(name.replaceAll("\\", "/"), url);
    urls.add(url);
  }
}
if (urls.size === 0) {
  console.log("crawl-files: no canonical links (no site URL set), no robots.txt or sitemap.xml written");
} else {
  const base = siteBase(pages);
  const list = [...urls].sort().map((url) => `  <url><loc>${escapeXml(url)}</loc></url>\n`).join("");
  writeFileSync(
    join(out, "sitemap.xml"),
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${list}</urlset>\n`,
  );
  // Crawlers only honour robots.txt at the origin root; for sub-path hosting, the Sitemap URL still names the real path.
  writeFileSync(join(out, "robots.txt"), `User-agent: *\nAllow: /\n\nSitemap: ${base}sitemap.xml\n`);
  console.log(`crawl-files: robots.txt, and sitemap.xml with ${urls.size} page(s)`);
}
