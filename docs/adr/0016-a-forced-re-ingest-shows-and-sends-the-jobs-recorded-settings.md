---
status: proposed
date: 2026-11-30
deciders: [smk762]
supersedes: []
superseded-by: []
tags: [ingest, datums, ui]
---

# 0016. A forced re-ingest shows every setting it sends, seeded from what the job recorded

## Context and problem

Once a job had an ingest record, ticking Replace showed only the re-ingest picker. The request still sent `t_srs`,
`s_srs`, `assume_vertical`, `operation`, `crop`, `res` and `interval` from hidden state, which held the form's
defaults. A re-ingest therefore fell back to the file's CRS and dropped the vertical assumption, pinned operation and
crop, with no sign on screen (#58; #61, audit finding `a7fd51c567`).

## Decision drivers

- A forced re-ingest must not send settings the panel hides, nor silently drop the job's recorded ones (#58, #61;
  `CLAUDE.md` "Must never happen").
- The UI does no datum logic ([ADR-0001](0001-the-survey-api-is-the-authority.md)). `job.json` records CRS names and
  definitions, not the request strings, so composing them in the UI would be datum logic (#58).

## Considered options

1. **Show the settings, seeded from `job.json` where the record gives them back unambiguously, and list the rest.**
   Chosen (#61).
2. **Show the settings with the form's defaults, and a banner naming the last run's.** #58's version. It did not
   prefill, because composing the request strings would be datum logic (#58). Dropped in favour of #61's when #58 was
   merged with `dev` (#58, merge commit b9cf2d3).

## Decision

- With Replace ticked, the Datums and Core pipeline settings show, pre-filled by `reingestSeed` (`src/lib/reingest.ts`)
  from the job's record: working CRS, assumed vertical, source override, pinned operation, crop, resolution and
  contour interval (#61).
- `reingestSeed` only echoes what the server recorded. A value it can't read back unambiguously stays empty and is
  listed in a banner, so the user chooses it again (#61; `src/lib/reingest.ts`).
- The assumed vertical and crop are parsed from survey's wording. If survey rewords them, those fields fall to the
  banner rather than take a wrong value (#61).
- `src/lib/rules.test.ts` ("a forced re-ingest sends only what the panel shows") and `src/lib/reingest.test.ts`
  enforce this (`CLAUDE.md` "Must never happen").

## Consequences

- Good: a re-ingest keeps the job's datums unless the user changes them, and every value sent is visible (#61).
- Bad: two fields depend on survey's wording, so a rewording there sends them to the banner until this repo catches up
  (#61).

## When to revisit

Not recorded.

## Sources

- smk762/argus-sightline#58 (the finding, and why it did not prefill), merge commit b9cf2d3.
- smk762/argus-sightline#61 (`reingestSeed`, the banner, the new "Must never happen" row).
- `CLAUDE.md` "Must never happen".
