// The two pieces of scripts/demo-record.mjs that decide what it writes: the README splice and the staged writes.
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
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

  // Audit pack-argus-sightline-c4cb3a6107: a failed rename left the temp files not yet renamed on disk.
  it("leaves no temp file when a rename fails", async () => {
    dir = mkdtempSync(join(tmpdir(), "write-together-"));
    mkdirSync(join(dir, "b"));
    writeFileSync(join(dir, "b", "keep"), "");
    await expect(writeTogether([[join(dir, "a"), "A"], [join(dir, "b"), "B"], [join(dir, "c"), "C"]])).rejects.toThrow();
    expect(readdirSync(dir).sort()).toEqual(["a", "b"]);
  });
});
