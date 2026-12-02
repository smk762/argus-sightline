---
status: accepted
date: 2026-11-08
deciders: [smk762]
supersedes: []
superseded-by: []
tags: [wire, types, survey]
---

# 0005. Generate the wire types from argus-survey's schema, pinned by commit

## Context and problem

Sightline renders survey's `job.json` and sends its step bodies (#1). Hand-written TypeScript types for those drift
silently when survey's models change. argus-studio already generated its wire types from pinned schemas with
`scripts/wire-types.mjs` (ff79df0, `CLAUDE.md` "Layout": "studio's tool plus `--local`"; argus-studio ADR-0005).

## Decision drivers

- A survey model change must fail the build here, not at run time (ff79df0, `CLAUDE.md` "Layout": "fix what tsc
  reports").
- Unreleased survey work must be usable before a tag exists (#1: the first pin was a merge commit, `7a46db0`).

## Considered options

Not recorded.

## Decision

- `src/lib/generated/survey.ts` is generated from `schema/survey-wire.schema.json` by `scripts/wire-types.mjs`, and is
  never hand-edited. CI's `npm run wire:check` fails when it doesn't match the pinned schema (ff79df0; `CLAUDE.md` "Must
  never happen").
- `schema/pins.json` pins survey by full commit sha and the schema's sha256. `npm run wire:pull` fetches the schema at
  the pin; `make wire-local` takes it from a local checkout. A `"tag": "local"` pin is for unreleased work only
  (ff79df0, `CLAUDE.md` "Layout").
- The pin follows survey's `dev` HEAD, not a release
  ([ADR-0006](0006-move-everything-that-records-survey-together.md)). #11 pinned `dev` HEAD; #16 then pinned the
  v0.1.0 release, and #24 moved the pin back to `dev` HEAD under #7's sync rule.

## Consequences

- Good: a model change surfaces as tsc errors, and a re-sync with no model change touches only the header line (#11,
  #24: "The schema is byte-identical"; #16's changes were additive and "Typecheck needed no UI changes").
- Bad: changing a survey model takes two steps across two repos: `argus-survey schema` there, then `make wire-local`
  here (`CLAUDE.md` "Layout").

## When to revisit

Not recorded.

## Sources

- Commit ff79df0, `CLAUDE.md` "Layout" (the generator and the pin workflow).
- smk762/argus-studio ADR-0005, "Generate wire types from schemas pinned at each package's `dev` commit".
- smk762/argus-sightline#1 (first pin, `7a46db0`), #11 (pinned `dev`), #16 (pinned v0.1.0), #7 (the sync rule), #24
  (back to `dev`), #68.
- `.github/workflows/ci.yml` (`wire:check`).
