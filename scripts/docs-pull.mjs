#!/usr/bin/env node
// Imports argus-survey's docs into docs/survey/ at the commit schema/pins.json pins
// (survey.tag), and records a sha256 per file in survey.docs. src/lib/sync.test.ts
// fails `make check` when a committed file no longer matches its hash, and the docs
// page (/docs/survey) renders these files, never survey's live branch.
//
//   node scripts/docs-pull.mjs        (or: make docs-pull / npm run docs:pull)
//
// Run it after changing the pin, in the same PR as `wire:pull` and `make demo-record`.
// The opsec gate (@dragonhound/argus-cortex/opsec, the suite's one set of rules) refuses the
// import if a file carries a private address, a home or host path, an email, a user@host target
// or a term in OPSEC_DENYLIST: the docs are served from this UI, so nothing personal may ride along.
// An image is refused if it carries any metadata (scripts/image-opsec.mjs): strip it in argus-survey, where the
// file's hash comes from. src/lib/opsec.test.ts holds the committed docs to the same rules in CI.

import { createHash } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { denylistFromEnv, opsecFindings } from "@dragonhound/argus-cortex/opsec";
import { imageFindings } from "./image-opsec.mjs";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const pinsPath = join(root, "schema", "pins.json");
const outDir = join(root, "docs", "survey");

// The importable set (argus-sightline#23). docs/cli.md is generated from survey's CLI
// and survey's tests fail when it is stale, so it is current at any commit.
const FILES = [
  "README.md",
  "docs/datums.md",
  "docs/steps.md",
  "docs/methods.md",
  "docs/provenance.md",
  "docs/api.md",
  "docs/cli.md",
  "docs/runbook.md",
  "docs/data-sources.md",
  "docs/atlas-showcase.md",
];

// Images the docs show, by survey path. The docs page loads images only from this origin,
// so any docs/img/* a file references is imported with it: by repo path or URL anywhere,
// or as a relative img/... from a file under docs/.
const IMAGE_REF = /docs\/img\/([\w.-]+\.(?:png|jpe?g|webp|gif))/g;
const RELATIVE_IMAGE_REF = /\]\((?:\.\/)?img\/([\w.-]+\.(?:png|jpe?g|webp|gif))/g;

const sha256 = (buf) => createHash("sha256").update(buf).digest("hex");

async function fetchFile(repo, commit, path) {
  const url = `https://raw.githubusercontent.com/${repo}/${commit}/${path}`;
  const resp = await fetch(url);
  if (!resp.ok) throw new Error(`${url}: HTTP ${resp.status}`);
  return Buffer.from(await resp.arrayBuffer());
}

async function main() {
  const pins = JSON.parse(await readFile(pinsPath, "utf8"));
  const { repo, tag } = pins.survey;
  if (!/^[0-9a-f]{40}$/.test(tag)) throw new Error(`survey.tag must be a full commit sha, not ${JSON.stringify(tag)}`);

  const denylist = denylistFromEnv(process.env);

  const fetchAll = async (paths) => Promise.all(paths.map(async (path) => [path, await fetchFile(repo, tag, path)]));
  const files = new Map(await fetchAll(FILES));
  const images = new Set();
  for (const [path, buf] of files) {
    const text = buf.toString("utf8");
    for (const m of text.matchAll(IMAGE_REF)) images.add(`docs/img/${m[1]}`);
    if (path.startsWith("docs/")) for (const m of text.matchAll(RELATIVE_IMAGE_REF)) images.add(`docs/img/${m[1]}`);
  }
  for (const [path, buf] of await fetchAll([...images].sort())) files.set(path, buf);

  const problems = [...files].flatMap(([p, buf]) =>
    p.endsWith(".md")
      ? opsecFindings(buf.toString("utf8"), denylist).map(({ rule, match, line }) => `${p}:${line}: ${rule}: ${match}`)
      : imageFindings(buf).map((found) => `${p}: image metadata: ${found} (strip it, e.g. exiftool -all= <file>)`),
  );
  if (problems.length > 0) {
    for (const problem of problems) console.error(problem);
    throw new Error("opsec gate: fix these in argus-survey before importing its docs");
  }

  await rm(outDir, { recursive: true, force: true });
  const docs = {};
  for (const [path, buf] of files) {
    await mkdir(dirname(join(outDir, path)), { recursive: true });
    await writeFile(join(outDir, path), buf);
    docs[path] = sha256(buf);
  }
  pins.survey.docs = docs;
  await writeFile(pinsPath, `${JSON.stringify(pins, null, 2)}\n`);
  console.log(`Imported ${files.size} files from ${repo}@${tag.slice(0, 7)} into docs/survey/.`);
}

await main();
