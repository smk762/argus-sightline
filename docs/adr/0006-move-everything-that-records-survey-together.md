---
status: accepted
date: 2026-11-13
deciders: [smk762]
supersedes: []
superseded-by: []
tags: [sync, survey, docs, demo]
---

# 0006. Keep one sync record of survey's `dev` HEAD, and move everything that records it in one PR

## Context and problem

Several things in this repo describe a particular argus-survey: the wire types, the imported docs, the README's demo
numbers and the hosted demo's tape. Each could follow a different survey commit, so the README could quote numbers
that the shipped docs or API no longer produce (#7, "Demo numbers").

## Decision drivers

- The suite's sync rule, an epic decision on 2026-11-13: "Docs, demo data and package versions must all be in sync at
  the tip of `dev`. Nothing is pinned to an old release." (#7, "Sync rule"; smk762/argus-studio#169).
- Extend the existing wire pin rather than add a second file (#7, "Sync rule").

## Considered options

Not recorded.

## Decision

- `schema/pins.json`'s survey entry is the sync record: survey's `dev` commit (`tag`, a full sha), its `version`, and a
  sha256 per file under `docs/survey/` (`docs`) (#11).
- `make demo-record` runs the demo kit through the live API with the same requests the panels send, and writes
  `schema/demo-record.json`, the pin's version and the README table between `demo-record` markers (#11).
- `src/lib/sync.test.ts` fails `make check` when the pin, the record, the README table, `KIT_TRUTH` or a docs hash
  disagree, or a measured value falls outside the demo's tolerance (#11, #24).
- `.github/workflows/survey-drift.yml` opens or updates one issue when survey `dev` moves past the pin (#11).
- A re-sync moves the pin, the wire types, the docs, the demo record and the tape together in one PR (#24, #68). Survey
  is built for a recording from a clone at the commit, because hatch-vcs needs a real `.git` (`CLAUDE.md` "Layout").

## Consequences

- Good: the README, the guided demo, the docs and the tape name one survey commit, and a disagreement fails
  `make check` (#11).
- Bad: a re-sync needs a local stack and two recordings. The drift issue's checklist lists the steps (#11, #24).
- Bad: survey's release tags are not reachable from its `dev`, so the recorded version reads `0.1.devN+g<sha>` rather
  than the release (#24, #68).

## When to revisit

Not recorded.

## Sources

- smk762/argus-sightline#7, "Sync rule" and its split comment; smk762/argus-studio#169.
- smk762/argus-sightline#11 (the sync record, `make demo-record`, `sync.test.ts`, `survey-drift.yml`).
- smk762/argus-sightline#24, #68 (re-syncs, and the version string).
- `CLAUDE.md` "Layout" ("Sync record").
