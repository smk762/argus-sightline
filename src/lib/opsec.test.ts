/**
 * The opsec gate over the committed survey docs (argus-sightline#124). `make docs-pull` runs the same gate, but it is
 * run by hand, usually without the private denylist, so CI checks what was committed. In GitHub Actions
 * `denylistFromEnv` throws when `OPSEC_DENYLIST` is empty (`.github/workflows/ci.yml` says which runs may skip it).
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { denylistFromEnv, opsecFindings } from "@dragonhound/argus-cortex/opsec";
import { describe, expect, it } from "vitest";
import { imageFindings } from "../../scripts/image-opsec.mjs";

const docs = join(__dirname, "..", "..", "docs", "survey");

describe("the imported survey docs", () => {
  it("name nothing private", () => {
    const denylist = denylistFromEnv(process.env);
    const files = readdirSync(docs, { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".md"));
    expect(files).toContain("README.md");
    const findings = files.flatMap((file) =>
      opsecFindings(readFileSync(join(docs, file), "utf8"), denylist).map((f) => ({ file, ...f })),
    );
    expect(findings).toEqual([]);
  });

  it("hold no other file than images without metadata", () => {
    const files = readdirSync(docs, { recursive: true, withFileTypes: true })
      .filter((f) => !f.isDirectory() && !f.name.endsWith(".md"))
      .map((f) => join(f.parentPath, f.name));
    expect(files.flatMap((file) => imageFindings(readFileSync(file)).map((found) => ({ file, found })))).toEqual([]);
  });
});
