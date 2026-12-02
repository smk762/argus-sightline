---
status: proposed
date: 2026-11-15
deciders: [smk762]
supersedes: []
superseded-by: []
tags: [demo, shared, ui]
---

# 0015. Vendor the dragonhound shared layer unchanged, and keep Sightline's own palette

## Context and problem

The hosted demo is one of the dragonhound.dev family of sites. They share a family strip and a light/dark switch that
holds one choice across the family (#28, "Changes to the live build"). A copy edited in one repo would drift from the
others.

## Decision drivers

- One strip and one theme switch across the family (#28; #29).

## Considered options

Not recorded.

## Decision

- dh-shared is vendored in `vendor/dh/` unchanged, recorded in `.dh-shared.json`, and re-synced with `sync-shared.mjs`
  (#28; #29). CI's `dh-shared` job fails on drift from upstream (#28; `CLAUDE.md` "Must never happen").
- `public/dh-theme.js` is a copy of the vendored file, and `src/lib/shared.test.ts` checks it (#29; `CLAUDE.md` "Must
  never happen").
- Both builds use `dh-theme.js` for light/dark: two states with the system as default and a cookie shared across the
  family. It replaced the three-state localStorage toggle (#28).
- The demo renders the family strip (`DemoStrip`, `data-dh-site="sightline"`) (#28, #29).
- The UI keeps its own palette rather than mapping to the `--dh-*` tokens (#28, "Follow-ups").

## Consequences

- Good: a new family member or strip change arrives as a re-sync, not an edit (#29, #33, #55).
- Bad: a dh-shared change reaches the site only after a re-sync and a redeploy of every demo (#56).
- Bad: the palette is not shared, so it can drift from the family's look (#28, "Follow-ups").

## When to revisit

Not recorded.

## Sources

- smk762/argus-sightline#28 ("Shared layer", "Changes to the live build", "Follow-ups").
- smk762/argus-sightline#29, #33, #55 (re-syncs).
- smk762/argus-sightline#56 (a re-sync needs every demo redeployed).
- `CLAUDE.md` "The hosted demo" ("Shared layer") and "Must never happen".
