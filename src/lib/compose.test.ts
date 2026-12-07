/**
 * What the stack's compose files give the containers. Survey runs steps for anyone who can reach it (no
 * authentication), so it gets the data it works on and nothing else: no suite settings file, whose credentials
 * belong to other services (argus-cortex ADR-0009 says how to mount it, once survey reads a setting from it).
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const root = join(__dirname, "..", "..");
const composeFiles = readdirSync(root).filter((f) => /^(docker-)?compose(\.[\w-]+)?\.ya?ml$/.test(f));
/** A compose file's lines with comments dropped, so a note about the suite file doesn't count as mounting it. */
const settings = (f: string): string =>
  readFileSync(join(root, f), "utf8")
    .split("\n")
    .map((line) => line.replace(/(^|\s)#.*$/, ""))
    .join("\n");

describe("compose files", () => {
  // Audit packs pack-argus-sightline-512f83b7ec and pack-argus-sightline-8892933569.
  it("mount no suite settings directory and join no suite group", () => {
    expect(composeFiles).toContain("compose.yaml");
    for (const f of composeFiles) {
      expect(settings(f), f).not.toMatch(/\/etc\/argus/);
      expect(settings(f), f).not.toMatch(/group_add|\b8120\b/);
    }
  });
});
