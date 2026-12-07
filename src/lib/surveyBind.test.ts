/**
 * The survey API has no authentication and runs steps by default (SURVEY_ALLOW_PROCESS=1), so whoever can reach its
 * port can run them. Its port stays on loopback unless someone widens SURVEY_BIND, and every place that offers the
 * wider bind says what it costs first.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const read = (f: string): string => readFileSync(join(__dirname, "..", "..", f), "utf8");

// Audit pack-argus-sightline-c879a66189.
describe("the survey API's bind", () => {
  it("defaults to loopback", () => {
    expect(read("compose.yaml")).toMatch(/^\s+- \$\{SURVEY_BIND:-127\.0\.0\.1\}:\$\{SURVEY_PORT:-8107\}:8107$/m);
  });

  it("is offered wider only after a warning that the API has no authentication", () => {
    const env = read(".env.example");
    const offer = env.indexOf("SURVEY_BIND=0.0.0.0");
    expect(offer).toBeGreaterThan(0);
    const before = env.slice(0, offer).split("\n").slice(-4).join("\n");
    expect(before).toMatch(/no authentication/);
    expect(before).toMatch(/SURVEY_ALLOW_PROCESS=0/);
    expect(read("compose.yaml")).toMatch(/no authentication[\s\S]{0,120}SURVEY_BIND on loopback/);
  });
});
