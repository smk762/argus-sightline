---
status: proposed
date: 2026-11-08
deciders: [smk762]
supersedes: []
superseded-by: []
tags: [measure, ui, survey]
---

# 0012. Stockpile volume and change default to the DSM

## Context and problem

argus-survey makes both a DTM (ground only) and a DSM (all surfaces) (#1, "Workflow"). The ground filter treats a
stockpile as something on the ground and removes it from the DTM, so a volume measured on the DTM reads about 10 % low
on the demo cone (ff79df0, `CLAUDE.md` "Gotchas").

## Decision drivers

- The guided demo shows each result against an analytically known answer (#1, "Guided demo"; #7, "The demo").

## Considered options

Not recorded.

## Decision

- The stockpile volume and change panels default to the DSM and say why (ff79df0, `CLAUDE.md` "Gotchas").
- The guided demo measures stockpiles on the DSM: 268.1 m³ truth, 268.2 m³ measured with the kit polygon (#1,
  "Verification").

## Consequences

- Good: the default gives the right volume for a pile, and the demo agrees with its truths (#1; README demo table).
- Bad: not recorded.

## When to revisit

Not recorded.

## Sources

- Commit ff79df0, `CLAUDE.md` "Gotchas" ("Stockpiles and change belong on the DSM").
- smk762/argus-sightline#1 ("Workflow", "Guided demo", "Verification").
- smk762/argus-sightline#7, "The demo".
