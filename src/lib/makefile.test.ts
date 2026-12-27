// Makefile guards named by the audit packs: survey exposure on every target that calls the API,
// a strict vendored-layer check, and Node tasks that do not depend on a host `node`.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const make = readFileSync(join(__dirname, "..", "..", "Makefile"), "utf8");
const recipe = (target: string): string => new RegExp(`^${target}:.*\\n((?:\\t.*\\n)+)`, "m").exec(make)?.[1] ?? "";

describe("Makefile", () => {
  // Audit pack-argus-sightline-696ba25477: demo-record and tape call the unauthenticated survey API.
  it("runs the survey exposure guard before targets that call the API", () => {
    for (const target of ["up", "up-published", "demo-record", "tape"]) {
      expect(recipe(target), target).toMatch(/\$\(SURVEY_GUARD\)/);
    }
  });

  // Audit pack-argus-sightline-88a758aefd: --allow-outdated let a mismatch with the published manifest pass.
  it("keeps shared-check strict, with outdated tolerance on its own target", () => {
    expect(recipe("shared-check")).toMatch(/sync-shared\.mjs --check/);
    expect(recipe("shared-check")).not.toMatch(/--allow-outdated/);
    expect(recipe("shared-check-outdated")).toMatch(/--allow-outdated/);
  });

  // Audit pack-argus-sightline-6b7e4dfd87: shared-check used host `node`. lock-check still needs host git.
  it("runs shared-check in the pinned node image", () => {
    expect(recipe("shared-check")).toMatch(/\$\(NPM\)/);
    expect(recipe("shared-check-outdated")).toMatch(/\$\(NPM\)/);
    expect(make).toMatch(/lock-check is the exception/);
  });
});
