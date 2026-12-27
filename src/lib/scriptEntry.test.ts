// Audit pack-argus-sightline-019cefbd12: the CI scripts ran main() only when import.meta.url (symlinks resolved)
// equalled process.argv[1] (not resolved). Through a symlinked checkout they did nothing and exited 0, a silent pass.
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";

const root = fileURLToPath(new URL("../../", import.meta.url));
const dir = mkdtempSync(join(tmpdir(), "script-entry-"));
const link = join(dir, "checkout");
symlinkSync(root, link, "dir");
afterAll(() => rmSync(dir, { recursive: true, force: true }));

/** Each script with arguments that make a run say something: a usage error, a missing export, a skip notice. */
const RUNS: [string, string[], number][] = [
  ["scripts/lock-drift.mjs", ["--max"], 2],
  ["scripts/check-static.mjs", [join(dir, "no-such-export")], 1],
  ["scripts/csp.mjs", [join(dir, "no-such-export")], 0],
];

describe("a CI script run through a symlinked checkout", () => {
  it.each(RUNS)("%s still runs", (script, args, status) => {
    const env = { ...process.env, SIGHTLINE_STATIC: "", NEXT_PUBLIC_SIGHTLINE_STATIC: "" };
    const run = spawnSync(process.execPath, [join(link, script), ...args], { cwd: dir, env, encoding: "utf8" });
    expect(run.status).toBe(status);
    expect(`${run.stdout}${run.stderr}`.trim()).not.toBe("");
  });
});
