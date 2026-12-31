/**
 * The survey API has no authentication. Compose leaves steps off until .env opts in; with
 * ARGUS_SURVEY_ALLOW_PROCESS=1 whoever can reach its port can run them. Its port stays on loopback unless
 * someone widens SURVEY_BIND, and every place that offers the wider bind says what it costs first.
 */
import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const read = (f: string): string => readFileSync(join(__dirname, "..", "..", f), "utf8");

// Audit pack-argus-sightline-c879a66189.
describe("the survey API's bind", () => {
  it("defaults to loopback", () => {
    expect(read("compose.yaml")).toMatch(/^\s+- \$\{SURVEY_BIND:-127\.0\.0\.1\}:\$\{SURVEY_PORT:-8107\}:8107$/m);
  });

  // Audit pack-argus-sightline-4a6b52f16d: a plain `docker compose up` skipped the make guard.
  it("refuses a wider bind with steps on even outside make", () => {
    const compose = read("compose.yaml");
    expect(compose).toMatch(/SURVEY_BIND: \$\{SURVEY_BIND:-127\.0\.0\.1\}/);
    expect(compose).toMatch(/refusing ARGUS_SURVEY_ALLOW_PROCESS/);
  });

  it("is offered wider only after a warning that the API has no authentication", () => {
    const env = read(".env.example");
    const offer = env.indexOf("SURVEY_BIND=0.0.0.0");
    expect(offer).toBeGreaterThan(0);
    const before = env.slice(0, offer).split("\n").slice(-4).join("\n");
    expect(before).toMatch(/no authentication/);
    expect(before).toMatch(/ARGUS_SURVEY_ALLOW_PROCESS=0/);
    expect(read("compose.yaml")).toMatch(/no authentication[\s\S]{0,120}SURVEY_BIND on loopback/);
  });
});

// Audit packs pack-argus-sightline-17b20b8110 and pack-argus-sightline-194145dc36: only a comment kept a wider bind
// from exposing step execution.
describe("make up's survey guard (scripts/survey-guard.mjs)", () => {
  const stack = (host_ip: string | undefined, allow?: string) => {
    const environment: Record<string, string> = allow === undefined ? {} : { ARGUS_SURVEY_ALLOW_PROCESS: allow };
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

  it("passes loopback and a browse-only deployment", async () => {
    const { openSteps } = await guard();
    for (const ip of ["127.0.0.1", "127.0.1.1", "::1", "localhost"]) expect(openSteps(stack(ip, "1")), ip).toBeNull();
    expect(openSteps(stack("0.0.0.0", "0"))).toBeNull();
  });

  // Audit pack-argus-sightline-0c7a177795: a missing `survey` key used to count as safe.
  it("fails closed when the survey service is missing", async () => {
    const { openSteps } = await guard();
    expect(openSteps({ services: {} })).toMatch(/no survey service/);
    expect(openSteps({ services: { api: { ports: [{ host_ip: "0.0.0.0", published: "8107" }], environment: {} } } })).toMatch(
      /no survey service/,
    );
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
    expect(openSteps({ services: { survey: { network_mode: "host", environment: { ARGUS_SURVEY_ALLOW_PROCESS: "0" } } } })).toBeNull();
    // Audit pack-argus-sightline-6745ab0a9f: legacy SURVEY_ALLOW_PROCESS=0 alone must not disable the exposure guard.
    expect(openSteps({ services: { survey: { network_mode: "host", environment: { SURVEY_ALLOW_PROCESS: "0" } } } })).toMatch(
      /network_mode: host[\s\S]*no authentication/,
    );
  });

  // Audit pack-argus-sightline-56f90d7282: survey can share another service's or container's network namespace.
  it("refuses survey sharing a published service or another container's network", async () => {
    const { openSteps } = await guard();
    const shared = {
      services: {
        survey: { network_mode: "service:proxy", environment: {} },
        proxy: { ports: [{ host_ip: "0.0.0.0", published: "8107" }], environment: {} },
      },
    };
    expect(openSteps(shared)).toMatch(/via proxy[\s\S]*no authentication/);
    expect(
      openSteps({
        services: {
          survey: { network_mode: "service:proxy", environment: {} },
          proxy: { ports: [{ host_ip: "127.0.0.1", published: "8107" }], environment: {} },
        },
      }),
    ).toBeNull();
    expect(openSteps({ services: { survey: { network_mode: "container:abc", environment: {} } } })).toMatch(
      /container:abc[\s\S]*no authentication/,
    );
  });

  // Audit pack-argus-sightline-8afe8016bc: shared-network service can use host/container networking, chain, or cycle.
  it("follows service: network_mode recursively and fails closed on host, container, cycles, and missing targets", async () => {
    const { openSteps } = await guard();
    expect(
      openSteps({
        services: {
          survey: { network_mode: "service:proxy", environment: {} },
          proxy: { network_mode: "host", environment: {} },
        },
      }),
    ).toMatch(/network_mode: host.*via proxy[\s\S]*no authentication/);
    expect(
      openSteps({
        services: {
          survey: { network_mode: "service:proxy", environment: {} },
          proxy: { network_mode: "container:ext", environment: {} },
        },
      }),
    ).toMatch(/container:ext.*via proxy[\s\S]*no authentication/);
    expect(
      openSteps({
        services: {
          survey: { network_mode: "service:a", environment: {} },
          a: { network_mode: "service:b", environment: {} },
          b: { ports: [{ host_ip: "0.0.0.0", published: "8107" }], environment: {} },
        },
      }),
    ).toMatch(/via a -> b[\s\S]*no authentication/);
    expect(
      openSteps({
        services: {
          survey: { network_mode: "service:a", environment: {} },
          a: { network_mode: "service:b", environment: {} },
          b: { ports: [{ host_ip: "127.0.0.1", published: "8107" }], environment: {} },
        },
      }),
    ).toBeNull();
    expect(
      openSteps({
        services: {
          survey: { network_mode: "service:a", environment: {} },
          a: { network_mode: "service:b", environment: {} },
          b: { network_mode: "service:a", environment: {} },
        },
      }),
    ).toMatch(/cycle[\s\S]*no authentication/);
    expect(
      openSteps({
        services: {
          survey: { network_mode: "service:survey", environment: {} },
        },
      }),
    ).toMatch(/cycle[\s\S]*no authentication/);
    expect(
      openSteps({
        services: {
          survey: { network_mode: "service:a", environment: {} },
          a: { network_mode: "service:missing", environment: {} },
        },
      }),
    ).toMatch(/no such service[\s\S]*no authentication/);
    expect(
      openSteps({
        services: {
          survey: { network_mode: "service:toString", environment: {} },
        },
      }),
    ).toMatch(/no such service[\s\S]*no authentication/);
  });

  // smk762/argus-cortex#409: the setting was renamed, and which name an image reads depends on its version.
  it("needs every name that is set to turn steps off", async () => {
    const { openSteps } = await guard();
    const wide = (environment: Record<string, string>) =>
      openSteps({ services: { survey: { ports: [{ host_ip: "0.0.0.0", published: "8107" }], environment } } });
    expect(wide({ ARGUS_SURVEY_ALLOW_PROCESS: "0" })).toBeNull();
    expect(wide({ ARGUS_SURVEY_ALLOW_PROCESS: "0", SURVEY_ALLOW_PROCESS: "0" })).toBeNull();
    // Audit pack-argus-sightline-6745ab0a9f: legacy name alone must fail closed.
    expect(wide({ SURVEY_ALLOW_PROCESS: "0" })).toMatch(/no authentication/);
    expect(wide({ ARGUS_SURVEY_ALLOW_PROCESS: "1" })).toMatch(/no authentication/);
    expect(wide({ ARGUS_SURVEY_ALLOW_PROCESS: "0", SURVEY_ALLOW_PROCESS: "1" })).toMatch(/no authentication/);
    expect(wide({ ARGUS_SURVEY_ALLOW_PROCESS: "1", SURVEY_ALLOW_PROCESS: "0" })).toMatch(/no authentication/);
  });

  it("runs before both make targets that start the stack", () => {
    const make = read("Makefile");
    expect(make).toMatch(/^SURVEY_GUARD = config --format json \| .*node scripts\/survey-guard\.mjs$/m);
    // Audit pack-argus-sightline-e647db26a7: without pipefail a failed `compose config` still ran the guard.
    expect(make).toMatch(/^SHELL := \/bin\/bash$/m);
    expect(make).toMatch(/^\.SHELLFLAGS := -o pipefail -c$/m);
    for (const target of ["up", "up-published"]) {
      const body = new RegExp(`^${target}:.*\\n((?:\\t.*\\n)+)`, "m").exec(make)?.[1] ?? "";
      // Audit pack-argus-sightline-d805bd36ca: `\S` accepted make's ignore-errors `-` prefix.
      expect(body, target).toMatch(/^\t(?!-).+\$\(SURVEY_GUARD\)\n\t.* up -d/);
      expect(body, target).not.toMatch(/^\t-/m);
    }
  });
});

// smk762/argus-cortex#409: an operator's .env may use either name of a renamed setting, or both.
describe("compose.yaml's survey container, from what .env sets", () => {
  type Env = Record<string, string>;
  const compose = read("compose.yaml");
  let bin = "";
  beforeAll(() => {
    bin = mkdtempSync(join(tmpdir(), "survey-stub-"));
    const stub = '#!/bin/sh\necho "started new=$ARGUS_SURVEY_ALLOW_PROCESS old=$SURVEY_ALLOW_PROCESS"\n';
    writeFileSync(join(bin, "argus-survey"), stub);
    chmodSync(join(bin, "argus-survey"), 0o755);
  });
  afterAll(() => rmSync(bin, { recursive: true, force: true }));

  /** The container's `name` as compose resolves it: `${VAR:-default}`, innermost first, blank counting as unset. */
  const resolve = (name: string, env: Env): string => {
    let value = new RegExp(`^      ${name}: (.*)$`, "m").exec(compose)?.[1] ?? "";
    expect(value, name).not.toBe("");
    while (/\$\{\w+:-[^${}]*\}/.test(value)) {
      value = value.replace(/\$\{(\w+):-([^${}]*)\}/g, (_, v: string, fallback: string) => env[v] || fallback);
    }
    expect(value, name).not.toContain("$");
    return value;
  };

  /**
   * Runs the survey service's start wrapper with a stub `argus-survey` that prints the setting it was given.
   * `override` is what a compose override adds to the container's environment.
   */
  const start = (env: Env, override: Env = {}) => {
    const block = /^      - \|\n((?: {8}.*\n)+)/m.exec(compose)?.[1] ?? "";
    expect(block).toContain("exec argus-survey serve");
    const script = block.replace(/^ {8}/gm, "").replaceAll("$$", "$");
    const names = ["ARGUS_SURVEY_ALLOW_PROCESS", "SURVEY_BIND"];
    const container = { ...Object.fromEntries(names.map((n) => [n, resolve(n, env)])), ...override };
    const run = spawnSync("/bin/sh", ["-c", script], { env: { NODE_ENV: "test", PATH: `${bin}:/usr/bin:/bin`, ...container }, encoding: "utf8" });
    return { status: run.status, out: run.stdout.trim(), err: run.stderr };
  };

  const NEW = "ARGUS_SURVEY_ALLOW_PROCESS";
  const OLD = "SURVEY_ALLOW_PROCESS";

  it("refuses a wider bind unless the setting resolves to 0, the new name winning", async () => {
    const { openSteps } = await import("../../scripts/survey-guard.mjs");
    const cases: [Env, boolean][] = [
      [{}, true],
      [{ [OLD]: "1" }, false],
      [{ [NEW]: "1" }, false],
      [{ [NEW]: "0", [OLD]: "1" }, true],
      [{ [NEW]: "1", [OLD]: "0" }, false],
      [{ [NEW]: "", [OLD]: "" }, true],
      [{ [OLD]: "0" }, true],
      [{ [NEW]: "0" }, true],
      [{ [NEW]: "0", [OLD]: "0" }, true],
      [{ [NEW]: "", [OLD]: "0" }, true],
    ];
    for (const [env, safe] of cases) {
      const what = JSON.stringify(env);
      const { status, out, err } = start({ ...env, SURVEY_BIND: "0.0.0.0" });
      expect(status, what).toBe(safe ? 0 : 1);
      if (safe) expect(out, what).toBe("started new=0 old=");
      else expect(err, what).toMatch(/refusing[\s\S]*no authentication/);
      // The make guard, on the same resolved environment, agrees.
      const environment = { [NEW]: resolve(NEW, env) };
      const stack = { services: { survey: { ports: [{ host_ip: "0.0.0.0", published: "8107" }], environment } } };
      expect(openSteps(stack) === null, `make guard, ${what}`).toBe(safe);
    }
  });

  it("refuses a wider bind when an override still turns steps on by the old name", () => {
    const { status, err } = start({ [NEW]: "0", SURVEY_BIND: "0.0.0.0" }, { [OLD]: "1" });
    expect(status).toBe(1);
    expect(err).toMatch(/refusing[\s\S]*no authentication/);
  });

  // Audit pack-argus-sightline-a604de8d9f: compose defaulted steps on, so a loopback API ran unauthenticated POSTs.
  it("defaults steps off unless .env opts in", () => {
    expect(compose).toMatch(/ARGUS_SURVEY_ALLOW_PROCESS: \$\{ARGUS_SURVEY_ALLOW_PROCESS:-\$\{SURVEY_ALLOW_PROCESS:-0\}\}/);
    expect(compose).toMatch(/ARGUS_SURVEY_ALLOW_PROCESS:-0/);
    expect(read(".env.example")).toMatch(/^ARGUS_SURVEY_ALLOW_PROCESS=1$/m);
    expect(start({}).out).toBe("started new=0 old=");
    expect(start({ [NEW]: "1" }).out).toBe("started new=1 old=");
  });

  it("gives survey the new name only, read from either name in .env, the new one winning", () => {
    expect(start({}).out).toBe("started new=0 old=");
    expect(start({ [OLD]: "0" }).out).toBe("started new=0 old=");
    expect(start({ [NEW]: "0" }).out).toBe("started new=0 old=");
    expect(start({ [NEW]: "0", [OLD]: "1" }).out).toBe("started new=0 old=");
    expect(start({ [NEW]: "1", [OLD]: "0" }).out).toBe("started new=1 old=");
    expect(compose).not.toMatch(/^      SURVEY_(ALLOW_PROCESS|CORS_ORIGINS):/m);
  });

  it("takes the CORS origins from either name", () => {
    const origins = (env: Env) => resolve("ARGUS_SURVEY_CORS_ORIGINS", env);
    const [a, b] = ["https://a.example", "https://b.example"];
    expect(origins({})).toBe("http://localhost:3107");
    expect(origins({ UI_PORT: "4000" })).toBe("http://localhost:4000");
    expect(origins({ SURVEY_CORS_ORIGINS: b })).toBe(b);
    expect(origins({ ARGUS_SURVEY_CORS_ORIGINS: a })).toBe(a);
    expect(origins({ ARGUS_SURVEY_CORS_ORIGINS: a, SURVEY_CORS_ORIGINS: b })).toBe(a);
  });

  // An image before 0.5.0 ignores the ARGUS_SURVEY_* names, and `latest` can move past what the UI is synced to.
  it("defaults to one survey release, the synced one when the pin is a release", () => {
    const tags = [...compose.matchAll(/image: \$\{SURVEY_IMAGE:-ghcr\.io\/smk762\/argus-survey:([^}]+)\}/g)].map((m) => m[1]);
    expect(tags).toHaveLength(2);
    expect(tags[0]).toMatch(/^\d+\.\d+\.\d+$/);
    expect(new Set(tags).size).toBe(1);
    const { version } = JSON.parse(read("schema/pins.json")).survey as { version: string };
    if (/^\d+\.\d+\.\d+$/.test(version)) expect(tags[0]).toBe(version);
  });
});

// Audit pack-argus-sightline-3d79cd1579: SURVEY_BIND limits the published port, not who on survey's network reaches it.
describe("compose.yaml's networks", () => {
  it("keep the UI's container off the unauthenticated API's network", () => {
    const service = (name: string) => read("compose.yaml").split(`\n  ${name}:`)[1].split(/\n(?: {0,2}\S)/)[0];
    expect(service("ui")).toMatch(/^    networks: \[ui\]$/m);
    expect(service("survey")).not.toMatch(/^    networks:/m);
  });
});
