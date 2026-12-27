import { describe, expect, it } from "vitest";
import { lockChurn, parseArgs } from "../../scripts/lock-drift.mjs";

type Pkgs = Record<string, { name?: string; version?: string; resolved?: string; integrity?: string }>;
const lock = (packages: Pkgs, lockfileVersion = 3, root = "x") => ({ lockfileVersion, packages: { "": { name: root }, ...packages } });
const pkg = (version: string) => ({ version, resolved: `https://registry.npmjs.org/p/-/p-${version}.tgz`, integrity: `sha512-${version}` });

describe("lockChurn (scripts/lock-drift.mjs, CI's lock-drift check)", () => {
  it("counts entries added, removed and moved, and ignores the root (package.json's own entry)", () => {
    const base = lock({ "node_modules/a": pkg("1.0.0"), "node_modules/b": pkg("2.0.0"), "node_modules/c": pkg("3.0.0") });
    const head = lock({ "node_modules/a": pkg("1.1.0"), "node_modules/b": pkg("2.0.0"), "node_modules/d": pkg("4.0.0") }, 3, "renamed");
    expect(lockChurn(base, head)).toMatchObject({
      changed: ["node_modules/a"],
      added: ["node_modules/d"],
      removed: ["node_modules/c"],
      total: 3,
      versionMoved: false,
    });
  });

  it("sees a regenerated lock: every transitive entry moves, or the lockfileVersion does", () => {
    const n = 200;
    const base = lock(Object.fromEntries(Array.from({ length: n }, (_, i) => [`node_modules/p${i}`, pkg("1.0.0")])));
    const regen = lock(Object.fromEntries(Array.from({ length: n }, (_, i) => [`node_modules/p${i}`, pkg("1.0.1")])));
    expect(lockChurn(base, regen).total).toBe(n);
    expect(lockChurn(base, lock(base.packages, 2)).versionMoved).toBe(true);
    expect(lockChurn(base, base).total).toBe(0);
  });

  it("refuses a lock without `packages` (lockfileVersion 1)", () => {
    expect(() => lockChurn({ lockfileVersion: 1 }, lock({}))).toThrow(/packages/);
  });
});

// Audit pack-argus-sightline-0537c710bc: `--max` with no value or a typo read as NaN, which passed every lock.
describe("parseArgs (scripts/lock-drift.mjs)", () => {
  it("reads the base ref and --max, with their defaults", () => {
    expect(parseArgs([])).toEqual({ ref: "origin/dev", max: 60 });
    expect(parseArgs(["origin/main", "--max", "10"])).toEqual({ ref: "origin/main", max: 10 });
    expect(parseArgs(["--max", "0", "abc123"])).toEqual({ ref: "abc123", max: 0 });
  });

  // Audit pack-argus-sightline-3621874d2f: with no --max, a lone base ref (index 0) was skipped as --max's value.
  it("reads a base ref given without --max", () => {
    expect(parseArgs(["origin/main"])).toEqual({ ref: "origin/main", max: 60 });
  });

  // Audit pack-argus-sightline-ea945e5b5b: `--max=10` was dropped unread and the looser default of 60 applied.
  it("reads --max=N, and refuses any other option rather than dropping it", () => {
    expect(parseArgs(["--max=10"])).toEqual({ ref: "origin/dev", max: 10 });
    expect(parseArgs(["origin/main", "--max=0"])).toEqual({ ref: "origin/main", max: 0 });
    for (const argv of [["--max=abc"], ["--max="], ["--max=-1"]]) {
      expect(() => parseArgs(argv), argv.join(" ")).toThrow(/--max needs a whole number/);
    }
    for (const argv of [["--maximum", "5"], ["--mx=5"], ["-m", "5"]]) {
      expect(() => parseArgs(argv), argv.join(" ")).toThrow(/unknown option/);
    }
  });

  it("refuses a --max that is missing, not a number, or negative", () => {
    for (const argv of [["--max"], ["--max", "abc"], ["--max", "-1"], ["--max", "1.5"], ["--max", ""]]) {
      expect(() => parseArgs(argv), argv.join(" ")).toThrow(/--max needs a whole number/);
    }
  });
});
