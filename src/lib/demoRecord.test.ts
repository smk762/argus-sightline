// The pieces of scripts/demo-record.mjs that decide what it reads and writes: the kit lookup, the README splice and
// the staged writes.
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { DEMO_END, DEMO_START, demoTable, spliceDemoTable } from "../../scripts/demo-table.mjs";
import { writeTogether } from "../../scripts/write-together.mjs";

const root = new URL("../../", import.meta.url);

// Audit pack-argus-sightline-f2256ae7f8: a second start marker dropped everything after it from the README.
describe("spliceDemoTable", () => {
  it("replaces the table between the markers and keeps the rest", () => {
    const readme = `intro\n${DEMO_START}\nold\n${DEMO_END}\noutro`;
    expect(spliceDemoTable(readme, "NEW")).toBe("intro\nNEW\noutro");
  });

  it("refuses a README unless each marker appears once, start first", () => {
    for (const readme of [
      "no markers",
      `${DEMO_START} a ${DEMO_END} b ${DEMO_START} c ${DEMO_END}`,
      `${DEMO_START} a ${DEMO_START} b ${DEMO_END}`,
      `${DEMO_END} a ${DEMO_START}`,
      `${DEMO_START} only`,
    ]) {
      expect(() => spliceDemoTable(readme, "NEW"), readme).toThrow(/exactly one/);
    }
  });

  it("leaves the README as it is when the table hasn't changed", () => {
    const readme = readFileSync(new URL("README.md", root), "utf8");
    const record = JSON.parse(readFileSync(new URL("schema/demo-record.json", root), "utf8"));
    expect(spliceDemoTable(readme, demoTable(record))).toBe(readme);
  });
});

// Audit pack-argus-sightline-c76a4df274: the three writes ran one after another, so a failed one left the others changed.
describe("writeTogether", () => {
  let dir = "";
  afterEach(() => {
    if (dir) rmSync(dir, { recursive: true, force: true });
    dir = "";
  });

  it("writes every file", async () => {
    dir = mkdtempSync(join(tmpdir(), "write-together-"));
    await writeTogether([[join(dir, "a"), "A"], [join(dir, "b"), "B"]]);
    expect([readFileSync(join(dir, "a"), "utf8"), readFileSync(join(dir, "b"), "utf8")]).toEqual(["A", "B"]);
    expect(readdirSync(dir).sort()).toEqual(["a", "b"]);
  });

  it("changes none of them, and leaves no temp file, when one can't be written", async () => {
    dir = mkdtempSync(join(tmpdir(), "write-together-"));
    writeFileSync(join(dir, "a"), "old");
    await expect(writeTogether([[join(dir, "a"), "new"], [join(dir, "missing", "b"), "B"]])).rejects.toThrow();
    expect(readFileSync(join(dir, "a"), "utf8")).toBe("old");
    expect(readdirSync(dir)).toEqual(["a"]);
    expect(existsSync(join(dir, "missing"))).toBe(false);
  });

  // Audit pack-argus-sightline-3e7561b4cb: a rename that failed mid-way left the earlier targets replaced and the
  // later temp files on disk. A target that is a directory now fails before any rename.
  it("changes none of them, and leaves no temp file, when one can't be replaced", async () => {
    dir = mkdtempSync(join(tmpdir(), "write-together-"));
    writeFileSync(join(dir, "a"), "old");
    mkdirSync(join(dir, "b"));
    writeFileSync(join(dir, "b", "keep"), "");
    await expect(writeTogether([[join(dir, "a"), "A"], [join(dir, "b"), "B"], [join(dir, "c"), "C"]])).rejects.toThrow();
    expect(readFileSync(join(dir, "a"), "utf8")).toBe("old");
    expect(readdirSync(dir).sort()).toEqual(["a", "b"]);
  });

  // Audit pack-argus-sightline-3700ab6dd0: one path named twice shared a temp name and failed half-way.
  it("refuses a path named twice before writing anything", async () => {
    dir = mkdtempSync(join(tmpdir(), "write-together-"));
    writeFileSync(join(dir, "a"), "old");
    await expect(writeTogether([[join(dir, "a"), "1"], [join(dir, "a"), "2"]])).rejects.toThrow(/more than once/);
    expect(readFileSync(join(dir, "a"), "utf8")).toBe("old");
    expect(readdirSync(dir)).toEqual(["a"]);
  });

  // Audit pack-argus-sightline-a0c942eab1: the temp name was `<target>.<pid>.tmp`, so a symlink planted there
  // redirected the write to whatever it pointed at.
  it("never writes through a symlink planted at a guessable temp name", async () => {
    dir = mkdtempSync(join(tmpdir(), "write-together-"));
    writeFileSync(join(dir, "victim"), "safe");
    symlinkSync(join(dir, "victim"), `${join(dir, "a")}.${process.pid}.tmp`);
    await writeTogether([[join(dir, "a"), "A"]]);
    expect(readFileSync(join(dir, "victim"), "utf8")).toBe("safe");
    expect(readFileSync(join(dir, "a"), "utf8")).toBe("A");
  });
});

// Audit pack-argus-sightline-f737b647ef: `endsWith("site-e1.laz")` took old-site-e1.laz for the kit, and its directory
// was never checked for site-e2.laz.
describe("kitDir", () => {
  it("finds the directory holding both kit files, by whole file name", async () => {
    const { kitDir } = await import("../../scripts/kit-dir.mjs");
    expect(kitDir(["demo/old-site-e1.laz", "demo/site-e2.laz"])).toBeNull();
    expect(kitDir(["a/site-e1.laz", "b/site-e2.laz", "kit/site-e1.laz", "kit/site-e2.laz"])).toBe("kit/");
    expect(kitDir(["site-e1.laz", "site-e2.laz"])).toBe("");
    expect(kitDir([])).toBeNull();
  });
});
