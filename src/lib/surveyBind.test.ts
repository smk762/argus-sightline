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

// Audit packs pack-argus-sightline-17b20b8110 and pack-argus-sightline-194145dc36: only a comment kept a wider bind
// from exposing step execution.
describe("make up's survey guard (scripts/survey-guard.mjs)", () => {
  const stack = (host_ip: string | undefined, allow?: string) => {
    const environment: Record<string, string> = allow === undefined ? {} : { SURVEY_ALLOW_PROCESS: allow };
    return { services: { survey: { ports: [{ host_ip, published: "8107" }], environment } } };
  };

  // Imported in each test, so the Makefile test still runs where the guard doesn't exist yet.
  const guard = () => import("../../scripts/survey-guard.mjs");

  it("refuses a survey port beyond loopback while steps run", async () => {
    const { openSteps } = await guard();
    for (const ip of ["0.0.0.0", "192.168.1.5", "::", "", undefined]) {
      expect(openSteps(stack(ip, "1")), String(ip)).toMatch(/no authentication/);
      expect(openSteps(stack(ip)), `${ip}, steps on by default`).toMatch(/no authentication/);
    }
  });

  it("passes loopback, a browse-only deployment and a stack with no survey", async () => {
    const { openSteps } = await guard();
    for (const ip of ["127.0.0.1", "127.0.1.1", "::1", "localhost"]) expect(openSteps(stack(ip, "1")), ip).toBeNull();
    expect(openSteps(stack("0.0.0.0", "0"))).toBeNull();
    expect(openSteps({ services: {} })).toBeNull();
  });

  // Audit pack-argus-sightline-3f2bb062a7: a port with no fixed host port (`ports: ["8107"]`) is published on an
  // ephemeral port on every interface, and host networking ignores `ports` altogether.
  it("refuses a port with no fixed host port and the host's network", async () => {
    const { openSteps } = await guard();
    const ephemeral = { services: { survey: { ports: [{ target: 8107 }], environment: {} } } };
    expect(openSteps(ephemeral)).toMatch(/0\.0\.0\.0:an ephemeral port[\s\S]*no authentication/);
    const loopback = { services: { survey: { ports: [{ host_ip: "127.0.0.1", target: 8107 }], environment: {} } } };
    expect(openSteps(loopback)).toBeNull();
    const host = { services: { survey: { network_mode: "host", environment: {} } } };
    expect(openSteps(host)).toMatch(/network_mode: host[\s\S]*no authentication/);
    expect(openSteps({ services: { survey: { network_mode: "host", environment: { SURVEY_ALLOW_PROCESS: "0" } } } })).toBeNull();
  });

  it("runs before both make targets that start the stack", () => {
    const make = read("Makefile");
    expect(make).toMatch(/^SURVEY_GUARD = config --format json \| .*node scripts\/survey-guard\.mjs$/m);
    for (const target of ["up", "up-published"]) {
      const body = new RegExp(`^${target}:.*\\n((?:\\t.*\\n)+)`, "m").exec(make)?.[1] ?? "";
      expect(body, target).toMatch(/^\t\S.*\$\(SURVEY_GUARD\)\n\t.* up -d/);
    }
  });
});
