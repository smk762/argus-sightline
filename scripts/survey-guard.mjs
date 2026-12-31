// Refuses to start a stack that would let the network run steps. The survey API has no authentication, so with
// ARGUS_SURVEY_ALLOW_PROCESS=1 anyone who can reach its port runs steps. Compose can't tie one setting to
// another, so `make up` and `make up-published` pipe the resolved stack (`docker compose config --format json`, which
// has read .env and the environment) through this first. Plain `docker compose up` skips it.
//
//   docker compose config --format json | node scripts/survey-guard.mjs
import { readFileSync, realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";

/** Host addresses that only this machine can reach. */
const LOOPBACK = /^(127(\.\d{1,3}){3}|::1|\[::1\]|localhost)$/;

/**
 * Whether the survey container's `environment` turns steps off: the current setting `ARGUS_SURVEY_ALLOW_PROCESS`
 * must be "0" (unset fails closed, even if the legacy `SURVEY_ALLOW_PROCESS` is "0"), and if the legacy
 * `SURVEY_ALLOW_PROCESS` is also present it must be "0" too.
 * @param {Record<string, string | null> | undefined} environment
 */
function stepsOff(environment) {
  if (!environment || !Object.hasOwn(environment, "ARGUS_SURVEY_ALLOW_PROCESS")) return false;
  if (String(environment.ARGUS_SURVEY_ALLOW_PROCESS) !== "0") return false;
  if (Object.hasOwn(environment, "SURVEY_ALLOW_PROCESS") && environment.SURVEY_ALLOW_PROCESS !== undefined) {
    return String(environment.SURVEY_ALLOW_PROCESS) === "0";
  }
  return true;
}

/**
 * Why the resolved compose config `config` lets the network run steps, or null when it doesn't: the survey service
 * publishes a port beyond loopback (an empty host_ip is every interface) or shares the host's network while it runs
 * steps. A port with no `published` value (`ports: ["8107"]`) is still published, on an ephemeral host port.
 * A missing `survey` service fails closed: the check would otherwise pass a renamed or mistyped service.
 * `network_mode: service:<name>` follows the target service recursively (with cycle detection) and checks its ports
 * and `network_mode`; cycles and missing services fail closed. `container:` cannot be resolved here, so it is treated
 * as open, like host networking.
 * @param {{services?: Record<string, {network_mode?: string, ports?: {host_ip?: string, published?: string, target?: number}[], environment?: Record<string, string | null>}>}} config
 * @returns {string | null}
 */
export function openSteps(config) {
  const services = config.services ?? {};
  const survey = Object.hasOwn(services, "survey") ? services.survey : undefined;
  if (!survey) return "the compose config has no survey service, so this guard cannot tell whether steps are exposed";
  if (stepsOff(survey.environment)) return null;
  const portsOf = (svc) => (svc.ports ?? []).filter((p) => !LOOPBACK.test(p.host_ip ?? ""));
  const label = (p) => `${p.host_ip || "0.0.0.0"}:${p.published || "an ephemeral port"}`;
  const where = [];
  const visited = new Set(["survey"]);
  /** @param {typeof survey} svc @param {string[]} chain */
  const inspect = (svc, chain) => {
    const via = chain.length ? ` via ${chain.join(" -> ")}` : "";
    where.push(...portsOf(svc).map((p) => `${label(p)}${via}`));
    const mode = String(svc.network_mode ?? "");
    // Host networking ignores `ports`: the API listens on the host's own interfaces.
    if (mode === "host") where.push(`the host's network (network_mode: host)${via}`);
    // Sharing another container's namespace: compose ignores own ports; external containers cannot be resolved here.
    else if (mode.startsWith("container:")) where.push(`another container's network (${mode})${via}`);
    else if (mode.startsWith("service:")) {
      const otherName = mode.slice("service:".length);
      if (visited.has(otherName)) {
        where.push(`network_mode: ${mode} (cycle)${via}`);
        return;
      }
      const other = Object.hasOwn(services, otherName) ? services[otherName] : undefined;
      if (!other) {
        where.push(`network_mode: ${mode} (no such service)${via}`);
        return;
      }
      visited.add(otherName);
      inspect(other, [...chain, otherName]);
    }
  };
  inspect(survey, []);
  if (!where.length) return null;
  return (
    `survey would publish ${where.join(", ")} with ARGUS_SURVEY_ALLOW_PROCESS=1, and its API has no authentication, so anyone who can ` +
    "reach it could run steps. Keep SURVEY_BIND on 127.0.0.1, set ARGUS_SURVEY_ALLOW_PROCESS=0 for a browse-only " +
    "deployment (and remove the old name, SURVEY_ALLOW_PROCESS, or set it to 0 too), or put an authenticating proxy in front and start the stack with docker compose yourself."
  );
}

// Run only when node was asked to run this file (real paths on both sides, as scripts/csp.mjs explains).
if (process.argv[1] && fileURLToPath(import.meta.url) === realpathSync(process.argv[1])) {
  const raw = readFileSync(0, "utf8");
  let config;
  try {
    config = JSON.parse(raw);
  } catch {
    console.error("survey-guard: stdin is not the JSON from `docker compose config --format json`");
    process.exit(1);
  }
  const problem = openSteps(config);
  if (problem) {
    console.error(`survey-guard: ${problem}`);
    process.exit(1);
  }
}
