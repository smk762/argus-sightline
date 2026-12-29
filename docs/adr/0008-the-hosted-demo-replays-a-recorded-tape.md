---
status: accepted
date: 2026-11-15
deciders: [smk762]
supersedes: []
superseded-by: []
tags: [demo, static-export, deploy]
---

# 0008. Publish the hosted demo as a static export that replays a recorded survey job

## Context and problem

sightline.dragonhound.dev has to show the whole workflow with no argus-survey behind it (#28). The live build renders
per request and calls the API from the browser ([ADR-0002](0002-the-browser-calls-the-survey-api-directly.md),
[ADR-0003](0003-resolve-config-per-request.md)), so on a static host it would show only "Cannot reach argus-survey".

## Decision drivers

- A public demo with no API, on a static host (#28).
- The live build stays unchanged (#28, "Changes to the live build").
- The demo shows a real survey run at the pinned commit
  ([ADR-0006](0006-move-everything-that-records-survey-together.md); #28).

## Considered options

1. **A static export that replays one recorded job.** Chosen; "modelled on argus-cull's recorded demo" (#28).

No other options are recorded.

## Decision

- `make pages` (`npm run build:pages`, `SIGHTLINE_STATIC=1`) is a static export to `out/` with no API and no route
  handlers (#28). It is a second build from the same tree, not a runtime mode.
- `staticDemo()` (`src/lib/demo.ts`) is a build-time constant. Code branches on it, never on runtime state such as
  `location.host`. `src/lib/rules.test.ts` enforces this (#38, #42).
- `surveyApi.ts` hands every call to `staticApi.ts` in the demo. Running a step replays its recorded events from
  `public/data-tape/` (#28; `CLAUDE.md` "The hosted demo").
- A step the tape lacks says in its panel what it would need, rather than showing a form (#28, "Not in this demo").
- Live-only files are named `*.live.ts` (`src/proxy.live.ts`, the docs image route), and only the live build treats
  them as routes (#28).
- `scripts/check-static.mjs` fails the export on a missing CSP, an API reference or a missing tape file (#28, #41).
- Recording: `make tape-data`, copy `.env.example` to `.env`, `make up`, then `make tape`, against the pinned survey commit (#28).
- Deployment follows argus-ci ADR-0007 (#57, #63, #66).

## Consequences

- Good: the demo needs no backend, and `scripts/demo-e2e.mjs` drives it in a browser without one (#28).
- Bad: cut/fill, change and accuracy can't be shown, because the public tile has no design surface, second epoch or
  check points (#28).
- Bad: the tape has to be re-recorded on every survey re-sync, which needs a local stack (#68).

## When to revisit

Not recorded.

## Sources

- smk762/argus-sightline#28 (the static build, the tape, the guards, the `*.live.ts` split).
- smk762/argus-sightline#38, #42 (branch on `staticDemo()`).
- smk762/argus-sightline#41 (the worker in `check-static`).
- smk762/argus-sightline#57, #63, #66 (deploys); smk762/argus-ci ADR-0007.
- `CLAUDE.md` "The hosted demo".
