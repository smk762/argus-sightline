---
status: accepted
date: 2026-11-08
deciders: [smk762]
supersedes: []
superseded-by: []
tags: [architecture, survey, thin-client]
---

# 0001. The survey API is the authority: no processing, datum logic or file paths in the UI

## Context and problem

Sightline is the web workspace for argus-survey, whose output is survey deliverables with "every datum, transformation
and command on the record" (#1; #7, "The demo"). A number the browser computed, or a datum it transformed, would carry
none of that provenance. A server path built in the browser would tie the UI to one host's layout.

## Decision drivers

- Deliverables and their provenance come from argus-survey alone (#1: "argus-survey keeps all processing, datum
  handling and provenance").
- The UI must work against any survey deployment, whose data root it cannot see (`CLAUDE.md` "What this is").

## Considered options

Not recorded.

## Decision

- Sightline is a thin client. It names inputs as `/inputs` lists them under `SURVEY_DATA_DIR`, runs steps over SSE, and
  renders `job.json` and the API's derived map views (ff79df0, `CLAUDE.md` "What this is"; #1).
- Allowed exceptions, each held by a check: `geo.ts` measures while drawing and never feeds a deliverable; `datum.ts`
  names datum chips and presets; `surveyApi.ts` builds `/jobs/<id>/…` URLs (#36).
- `src/lib/rules.test.ts` enforces the shape: trig only in `geo.ts`; EPSG codes only in the chips, presets, kit truths
  and refusal text; no projection definition; product data decoded only in `PointView.tsx`; no absolute server path
  literal; and only pinned callers of `lineLength`/`ringArea` (#36, #39, #42).

## Consequences

- Good: every number on screen comes from survey's record, with its provenance (#1; #11, the "Made with" line).
- Good: a planted breach fails `make check` (#42, "Testing").
- Bad: the checks test code shape, so a breach outside their patterns still needs review (`CLAUDE.md` "Must never
  happen").

## When to revisit

Not recorded.

## Sources

- smk762/argus-sightline#1 and commit ff79df0 (the first version and its `CLAUDE.md`).
- smk762/argus-sightline#7, "The demo".
- smk762/argus-sightline#36 (the fuzzy line and its allowed exceptions), #39 (`geo.ts` callers), #42 (the checks).
- smk762/argus-sightline#11 (the "Made with" line read from `job.json`).
- `CLAUDE.md` "What this is" and "Must never happen".
