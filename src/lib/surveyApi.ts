/**
 * Thin client for the argus-survey API (:8107). Shapes come from the generated
 * wire types (schema/survey-wire.schema.json); the job sidecar `job.json` is the
 * contract. The UI never sends a filesystem path: inputs are names under the
 * server's ARGUS_SURVEY_DATA_DIR (as `/inputs` lists them) and products are addressed
 * by `(job_id, kind)`.
 *
 * Writes are gated here, not in components: `runStep` refuses before the wire
 * when the server's current `/health` says it is read-only (studio#75's rule).
 *
 * The hosted demo (`staticDemo()`) answers every call from the recorded tape instead
 * (staticApi.ts), and `runStep` replays the recording; each branch is a build-time
 * constant, so the live build carries none of it.
 */

import { readSse } from "@dragonhound/argus-cortex/sse";

import type {
  CommandEvent,
  DoctorReport,
  DoneEvent,
  ErrorEvent,
  HealthInfo,
  JobDigest,
  JobSidecar,
  RasterView,
  StartEvent,
  StepEvent,
  WarningEvent,
} from "@/lib/generated/survey";
import { staticDemo } from "@/lib/demo";
import { surveyUrl } from "@/lib/runtimeConfig";
import * as tape from "@/lib/staticApi";
import { StepFailed } from "@/lib/stepFailed";

export { StepFailed };

export type Inputs = { points: string[]; vectors: string[]; rasters: string[]; tables: string[] };

export type SurveyEvent =
  | { event: "start"; data: StartEvent }
  | { event: "step"; data: StepEvent }
  | { event: "command"; data: CommandEvent }
  | { event: "warning"; data: WarningEvent }
  | { event: "done"; data: DoneEvent }
  | { event: "error"; data: ErrorEvent };

export const STEP_IDS = [
  "ingest",
  "qa",
  "ground",
  "surfaces",
  "contours",
  "volume",
  "cutfill",
  "change",
  "accuracy",
  "profile",
  "report",
  "run",
] as const;
export type StepId = (typeof STEP_IDS)[number];

export class ApiError extends Error {
  readonly status: number;
  constructor(message: string, status: number, options?: ErrorOptions) {
    super(message, options);
    this.name = "ApiError";
    this.status = status;
  }
}

/** The server said no before anything ran: read-only posture, or a step already running (409). */
export class Refused extends Error {
  constructor(message: string) {
    super(message);
    this.name = "Refused";
  }
}

const JOB_ID = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
export const isSafeJobId = (id: string): boolean => JOB_ID.test(id) && id.length <= 128;

/**
 * The path for `segments` under `/jobs/`, or an `ApiError` (400) before the wire. `encodeURIComponent` leaves
 * `.` and `..` alone, and URL normalisation would turn `/jobs/../web/x` into `/web/x`: the read paths check
 * the job id (and product kind) the way `runStep` does.
 */
function jobPath(job: string, ...rest: string[]): string {
  if (!isSafeJobId(job)) throw new ApiError(`"${job}" is not a valid job id (letters, digits, . _ -)`, 400);
  for (const part of rest) if (!isSafeJobId(part)) throw new ApiError(`"${part}" is not a valid product kind`, 400);
  return `/jobs/${[job, ...rest].map(encodeURIComponent).join("/")}`;
}

const url = (path: string): string => `${surveyUrl()}${path}`;

async function detail(resp: Response): Promise<string> {
  try {
    const body = await resp.json();
    if (typeof body?.detail === "string") return body.detail;
    return JSON.stringify(body?.detail ?? body);
  } catch {
    return resp.statusText || `HTTP ${resp.status}`;
  }
}

async function getJson<T>(path: string, init?: RequestInit): Promise<T> {
  let resp: Response;
  try {
    resp = await fetch(url(path), { cache: "no-store", ...init });
  } catch (err) {
    throw new ApiError(`cannot reach argus-survey at ${surveyUrl() || "this origin"} (${String(err)})`, 0);
  }
  if (!resp.ok) throw new ApiError(await detail(resp), resp.status);
  return (await resp.json()) as T;
}

export async function getHealth(): Promise<HealthInfo> {
  return staticDemo() ? await tape.health() : await getJson<HealthInfo>("/health");
}

type Doctor = DoctorReport & { ok: boolean };
export const getDoctor = () => (staticDemo() ? tape.doctor<Doctor>() : getJson<Doctor>("/doctor"));
export const getInputs = () => (staticDemo() ? tape.inputs<Inputs>() : getJson<Inputs>("/inputs"));
export const listJobs = async (): Promise<JobDigest[]> =>
  staticDemo() ? tape.jobs() : (await getJson<{ jobs: JobDigest[] }>("/jobs")).jobs;

/** The sidecar, or `null` when the job does not exist yet (a new survey). */
export async function getJob(id: string): Promise<JobSidecar | null> {
  const path = jobPath(id);
  if (staticDemo()) return tape.job(id);
  try {
    return await getJson<JobSidecar>(path);
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) return null;
    throw err;
  }
}

/**
 * Where a product downloads from. In the hosted demo, "" for a product the tape leaves out (see `hasProduct`),
 * and "" for a job id or kind that is not one.
 */
export const productUrl = (job: string, kind: string): string => {
  if (!isSafeJobId(job) || !isSafeJobId(kind)) return "";
  return staticDemo() ? tape.productUrl(job, kind) : url(jobPath(job, kind));
};

/** Whether a product can be downloaded here: always from a live server, only what the tape carries in the demo. */
export const hasProduct = (job: string, kind: string): boolean => !staticDemo() || tape.hasProduct(job, kind);

export async function getRasterView(job: string, kind: string): Promise<RasterView & { imageUrl: string }> {
  const path = jobPath(job, "web", kind);
  if (staticDemo()) return tape.rasterView(job, kind);
  const view = await getJson<RasterView>(path);
  return { ...view, imageUrl: url(view.url) };
}

export async function getVectorView(job: string, kind: string): Promise<GeoJSON.FeatureCollection> {
  const path = jobPath(job, "web", kind);
  return staticDemo() ? tape.vectorView(job, kind) : getJson<GeoJSON.FeatureCollection>(path);
}

/**
 * Run one step and stream its events to `onEvent`. Resolves with the `done`
 * payload; rejects with the `error` event's message (and stderr tail), a
 * `Refused` when the server is read-only or busy, or an `ApiError`.
 */
export async function runStep(
  job: string,
  step: StepId,
  body: object,
  onEvent: (e: SurveyEvent) => void,
  signal?: AbortSignal,
): Promise<DoneEvent> {
  if (!isSafeJobId(job)) throw new Refused(`"${job}" is not a valid job id (letters, digits, . _ -)`);
  if (staticDemo()) {
    try {
      return await tape.replayStep(job, step, onEvent, signal);
    } catch (err) {
      throw err instanceof tape.NotRecorded ? new Refused(err.message) : err;
    }
  }
  // Refresh `/health` on every step: a restart or ARGUS_SURVEY_ALLOW_PROCESS toggle must not keep a stale read_only.
  const health = await getHealth();
  if (health.read_only) {
    throw new Refused(
      "This argus-survey server is read-only (start it with ARGUS_SURVEY_ALLOW_PROCESS=1 to run steps; " +
        "argus-survey 0.4.0 and older: SURVEY_ALLOW_PROCESS=1).",
    );
  }
  let resp: Response;
  try {
    resp = await fetch(url(`/jobs/${encodeURIComponent(job)}/${step}`), {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "text/event-stream" },
      body: JSON.stringify(body),
      signal,
    });
  } catch (err) {
    // A cancel is the caller's own doing: hand it back as the AbortError it is, as a cancel mid-stream does.
    if (signal?.aborted || (err instanceof Error && err.name === "AbortError")) throw err;
    throw new ApiError(`cannot reach argus-survey (${String(err)})`, 0, { cause: err });
  }
  if (resp.status === 403 || resp.status === 409) throw new Refused(await detail(resp));
  if (!resp.ok) throw new ApiError(await detail(resp), resp.status);
  if (!resp.body) throw new ApiError("argus-survey's response had no body", 0);
  let done: DoneEvent | null = null;
  try {
    await readSse(resp.body, (frame) => {
      const e = frame as SurveyEvent;
      onEvent(e);
      if (e.event === "done") done = e.data;
      if (e.event === "error") throw new StepFailed(e.data);
    });
  } catch (err) {
    if (err instanceof StepFailed) throw err;
    // The step already reported its result: a reset or cancel while the body closes doesn't undo it.
    if (done) return done;
    if (signal?.aborted || (err instanceof Error && err.name === "AbortError")) throw err;
    throw new ApiError(`the stream failed (${String(err)}; server restarted?)`, 0, { cause: err });
  }
  if (!done) throw new ApiError("the stream ended without a result (server restarted?)", 0);
  return done;
}
