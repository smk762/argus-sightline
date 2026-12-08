// scripts/write-together.mjs on the paths the plain-filesystem tests in demoRecord.test.ts can't reach: a rollback
// whose own rename fails, and targets that are symlinks or carry mode bits.
import { chmodSync, lstatSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

/** Which renames fail, by their (from, to): set per test, cleared after each. */
type RenameFails = (from: string, to: string) => boolean;
const never: RenameFails = () => false;
const fail = vi.hoisted(() => ({ rename: (() => false) as (from: string, to: string) => boolean }));

vi.mock("node:fs/promises", async (importOriginal) => {
  const fs = await importOriginal<typeof import("node:fs/promises")>();
  return {
    ...fs,
    rename: (from: string, to: string) =>
      fail.rename(from, to) ? Promise.reject(Object.assign(new Error(`EIO: rename ${from}`), { code: "EIO" })) : fs.rename(from, to),
  };
});

const { writeTogether } = await import("../../scripts/write-together.mjs");

describe("writeTogether", () => {
  let dir = "";
  afterEach(() => {
    fail.rename = never;
    if (dir) rmSync(dir, { recursive: true, force: true });
    dir = "";
  });

  // Audit pack-argus-sightline-750ff76a52: a failed restore still removed the backup, the original's only copy.
  it("keeps the backup of a target it couldn't put back, and names it in the error", async () => {
    dir = mkdtempSync(join(tmpdir(), "write-together-"));
    const [a, b] = [join(dir, "a"), join(dir, "b")];
    writeFileSync(a, "old a");
    writeFileSync(b, "old b");
    // b's rename fails, so a is rolled back; then a's restore fails too.
    fail.rename = (from, to) => (from.endsWith(".tmp") && to === b) || (from.endsWith(".bak") && to === a);
    const err = await writeTogether([[a, "A"], [b, "B"]]).catch((e: Error) => e);
    expect(err).toBeInstanceOf(Error);
    expect((err as Error).message).toMatch(/EIO: rename .*, and the rollback failed: the originals are kept at /);
    const kept = readdirSync(dir).filter((n) => n.endsWith(".bak"));
    expect(kept).toHaveLength(1);
    expect(kept[0].startsWith("a.")).toBe(true);
    expect((err as Error).message).toContain(join(dir, kept[0]));
    expect(readFileSync(join(dir, kept[0]), "utf8")).toBe("old a");
    expect(readFileSync(b, "utf8")).toBe("old b");
    expect(readdirSync(dir).filter((n) => n.endsWith(".tmp"))).toEqual([]);
  });

  it("removes every backup when the rollback succeeds, and throws the original error", async () => {
    dir = mkdtempSync(join(tmpdir(), "write-together-"));
    const [a, b] = [join(dir, "a"), join(dir, "b")];
    writeFileSync(a, "old a");
    writeFileSync(b, "old b");
    fail.rename = (from, to) => from.endsWith(".tmp") && to === b;
    await expect(writeTogether([[a, "A"], [b, "B"]])).rejects.toThrow(/^EIO: rename /);
    expect(readdirSync(dir).sort()).toEqual(["a", "b"]);
    expect([readFileSync(a, "utf8"), readFileSync(b, "utf8")]).toEqual(["old a", "old b"]);
  });

  // Audit pack-argus-sightline-06e2b853e4: renaming over a symlink replaced it with a plain file, and a target's mode
  // bits fell back to the umask, where writeFile keeps both.
  it("writes through a symlinked target and keeps a target's mode, as writeFile would", async () => {
    dir = mkdtempSync(join(tmpdir(), "write-together-"));
    const [real, link, script] = [join(dir, "real"), join(dir, "link"), join(dir, "script")];
    writeFileSync(real, "old");
    symlinkSync(real, link);
    writeFileSync(script, "old");
    chmodSync(script, 0o750);
    await writeTogether([[link, "new"], [script, "#!/bin/sh"]]);
    expect(lstatSync(link).isSymbolicLink()).toBe(true);
    expect(readFileSync(real, "utf8")).toBe("new");
    expect(statSync(script).mode & 0o7777).toBe(0o750);
    expect(readFileSync(script, "utf8")).toBe("#!/bin/sh");
    expect(readdirSync(dir).sort()).toEqual(["link", "real", "script"]);
  });

  it("refuses a target named twice through a symlink", async () => {
    dir = mkdtempSync(join(tmpdir(), "write-together-"));
    const [real, link] = [join(dir, "real"), join(dir, "link")];
    writeFileSync(real, "old");
    symlinkSync(real, link);
    await expect(writeTogether([[real, "1"], [link, "2"]])).rejects.toThrow(/more than once/);
    expect(readFileSync(real, "utf8")).toBe("old");
  });
});
