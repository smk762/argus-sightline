---
status: proposed
date: 2026-11-15
deciders: [smk762]
supersedes: []
superseded-by: []
tags: [demo, privacy, data]
---

# 0009. The demo tape holds only public data

## Context and problem

The hosted demo publishes everything under `public/data-tape/`: the recorded inputs, the requests, `job.json` and the
products ([ADR-0008](0008-the-hosted-demo-replays-a-recorded-tape.md)). A recording made from a client's survey would
publish that client's site. Nothing checked this: `check-static` looked only at whether files were present and their
size (#32, "Must-nevers not in CLAUDE.md yet").

## Decision drivers

- A privacy rule for a public site (#32).
- The suite's opsec rule: "The demo site and any example data use generic or synthetic locations" (#7, "Opsec").

## Considered options

Not recorded.

## Decision

- The tape is recorded from USGS 3DEP lidar (`USGS_LPC_CA_LosAngeles_2016_LAS_2018`), a ~300 × 300 m window over an
  aggregate yard. It is public domain, and `public/data-tape/PROVENANCE.md` records its provenance and licence (#28).
- `src/lib/tapeProvenance.test.ts` keeps an allowlist of public datasets. Every input named in `inputs.json`, each
  recorded step's request, and `job.json`'s inputs and `/data/in/` paths must be a file of an allowlisted dataset. The
  Makefile's `TAPE_EPT` must be the dataset's public URL, and the recorded cloud's bounds must equal `TAPE_BOUNDS`.
  `PROVENANCE.md` must credit the source and licence, and the drawn vectors in `scripts/tape-data/` must lie inside the
  tile and carry nothing but a name (#39).
- `make tape-data` fetches exactly that window, so anyone can reproduce the input (#28; `Makefile`).

## Consequences

- Good: a private input fails `make check` before it can reach the site (#39: each case was broken by hand and seen to
  fail).
- Bad: the demo can only show what one public tile supports, so cut/fill, change and accuracy are not in it (#28).
- Bad: a new public dataset needs an allowlist entry along with its recording (#39).

## When to revisit

Not recorded.

## Sources

- smk762/argus-sightline#28 (the dataset and `PROVENANCE.md`).
- smk762/argus-sightline#32 (the missing rule), #39 (`tapeProvenance.test.ts`).
- smk762/argus-sightline#7, "Opsec".
- `Makefile`, `tape-data` (`TAPE_EPT`, `TAPE_BOUNDS`).
