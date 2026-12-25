import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { replaceDir } from "../../scripts/replace-dir.mjs";

// Audit pack-argus-sightline-4b831400c0: record-tape.mjs deleted the tape before downloads that could still fail.
// It now records into a staging directory and swaps it in with replaceDir only once every file is written.
let dir: string;
const tape = () => join(dir, "data-tape");
const staging = () => join(dir, ".data-tape.tmp");

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "replace-dir-"));
  mkdirSync(tape());
  writeFileSync(join(tape(), "tape.json"), "old");
  writeFileSync(join(tape(), "stale.png"), "old");
  mkdirSync(staging());
  writeFileSync(join(staging(), "tape.json"), "new");
});

afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe("replaceDir", () => {
  it("swaps the staged directory in whole: new files, no stale ones, no staging or backup left", async () => {
    await replaceDir(staging(), tape());
    expect(readdirSync(tape())).toEqual(["tape.json"]);
    expect(readFileSync(join(tape(), "tape.json"), "utf8")).toBe("new");
    expect(readdirSync(dir)).toEqual(["data-tape"]);
  });

  it("puts a first tape in place when there was none", async () => {
    rmSync(tape(), { recursive: true });
    await replaceDir(staging(), tape());
    expect(readFileSync(join(tape(), "tape.json"), "utf8")).toBe("new");
  });

  it("leaves the old tape intact when there is nothing staged", async () => {
    rmSync(staging(), { recursive: true });
    await expect(replaceDir(staging(), tape())).rejects.toThrow();
    expect(readFileSync(join(tape(), "tape.json"), "utf8")).toBe("old");
    expect(existsSync(join(tape(), "stale.png"))).toBe(true);
  });
});
