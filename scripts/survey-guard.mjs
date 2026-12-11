// Refuses to start a stack that would let the network run steps. The survey API has no authentication, so with
// SURVEY_ALLOW_PROCESS=1 (the default) anyone who can reach its port runs steps. Compose can't tie one setting to
// another, so `make up` and `make up-published` pipe the resolved stack (`docker compose config --format json`, which
// has read .env and the environment) through this first. Plain `docker compose up` skips it.
//
//   docker compose config --format json | node scripts/survey-guard.mjs
import { readFileSync, realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";

/** Host addresses that only this machine can reach. */
const LOOPBACK = /^(127(\.\d{1,3}){3}|::1|\[::1\]|localhost)$/;

/**
 * Why the resolved compose config `config` lets the network run steps, or null when it doesn't: the survey service
 * publishes a port beyond loopback (an empty host_ip is every interface) or shares the host's network while it runs
 * steps. A port with no `published` value (`ports: ["8107"]`) is still published, on an ephemeral host port.
 * @param {{services?: Record<string, {network_mode?: string, ports?: {host_ip?: string, published?: string, target?: number}[], environment?: Record<string, string | null>}>}} config
 * @returns {string | null}
 */
export function openSteps(config) {
  const survey = config.services?.survey;
  if (!survey) return null;
  if (String(survey.environment?.SURVEY_ALLOW_PROCESS ?? "1") === "0") return null;
  const open = (survey.ports ?? []).filter((p) => !LOOPBACK.test(p.host_ip ?? ""));
  const where = open.map((p) => `${p.host_ip || "0.0.0.0"}:${p.published || "an ephemeral port"}`);
  // Host networking ignores `ports`: the API listens on the host's own interfaces.
  if (survey.network_mode === "host") where.push("the host's network (network_mode: host)");
  if (!where.length) return null;
  return (
    `survey would publish ${where.join(", ")} with SURVEY_ALLOW_PROCESS=1, and its API has no authentication, so anyone who can ` +
    "reach it could run steps. Keep SURVEY_BIND on 127.0.0.1, set SURVEY_ALLOW_PROCESS=0 for a browse-only " +
    "deployment, or put an authenticating proxy in front and start the stack with docker compose yourself."
  );
}

// Run only when node was asked to run this file (real paths on both sides, as scripts/csp.mjs explains).
if (process.argv[1] && fileURLToPath(import.meta.url) === realpathSync(process.argv[1])) {
  const problem = openSteps(JSON.parse(readFileSync(0, "utf8")));
  if (problem) {
    console.error(`survey-guard: ${problem}`);
    process.exit(1);
  }
}
