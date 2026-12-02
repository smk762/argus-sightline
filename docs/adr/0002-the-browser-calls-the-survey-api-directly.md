---
status: accepted
date: 2026-11-08
deciders: [smk762]
supersedes: []
superseded-by: []
tags: [architecture, api, cors]
---

# 0002. The browser calls the survey API directly over CORS; Sightline has no API proxy

## Context and problem

Sightline's pages talk to argus-survey on :8107 (#1). The Next server could relay those calls, or the browser could
make them itself. A relay is another hop that has to stream SSE, serve COPC range requests and pass errors through
unchanged (#1, "Workflow" and "3D points").

## Decision drivers

- Do as argus-studio does: "the browser calls the API directly (CORS), as in argus-studio" (ff79df0, `CLAUDE.md`
  "Conventions"; argus-studio ADR-0002).
- The hosted demo is a static export with no server at all ([ADR-0008](0008-the-hosted-demo-replays-a-recorded-tape.md);
  #28).

## Considered options

1. **The browser calls the API directly, over CORS.** Chosen (ff79df0).
2. **A server-side proxy in Next.** Ruled out by the same convention (ff79df0). No further reasoning is recorded.

## Decision

- Every API call goes from the browser to the URL that `surveyUrl()` returns at use time
  ([ADR-0003](0003-resolve-config-per-request.md)). The API runs with `--cors` for the UI's origin, and compose sets
  `SURVEY_CORS_ORIGINS` because survey's default is `localhost:3000` (`compose.yaml`; `CLAUDE.md` "Gotchas").
- The only route handler is the docs image route; there are no rewrites. `src/lib/rules.test.ts` fails otherwise (#39).

## Consequences

- Good: SSE and range requests reach survey unchanged, and the same client code serves the live build and the
  static demo's seam (`surveyApi.ts`; #28).
- Bad: survey must allow the UI's origin, and a LAN or proxy deployment has to set both `SURVEY_CORS_ORIGINS` and the
  browser's API URL (README, configuration table).
- Bad: the API URL has to be one the browser can reach, not a compose DNS name
  ([ADR-0004](0004-name-the-browsers-api-base-argus-survey-browser-url.md); #53).

## When to revisit

Not recorded.

## Sources

- Commit ff79df0, `CLAUDE.md` "Conventions" (the original rule).
- smk762/argus-studio ADR-0002, "The browser calls each backend directly".
- smk762/argus-sightline#1, #28, #39 (the route and rewrites check), #53.
- `compose.yaml`, survey service (`--cors`, `SURVEY_CORS_ORIGINS`).
