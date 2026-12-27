---
status: accepted
date: 2026-11-08
deciders: [smk762]
supersedes: []
superseded-by: []
tags: [config, deploy]
---

# 0003. Resolve config per request; never bake it into the client bundle

## Context and problem

The API URL, basemap and studio link differ per deployment (#1, "Plumbing"). Next inlines `NEXT_PUBLIC_*` values at
build time, so an image built that way serves one origin only. argus-studio hit the same problem and fixed it in
smk762/argus-studio#56.

## Decision drivers

- One image deploys to any origin (README: "The config is read per request, not baked in at build time").
- Follow argus-studio's fix (ff79df0, `CLAUDE.md` "Gotchas", "(studio#56)"; argus-studio ADR-0001).

## Considered options

Not recorded.

## Decision

- The server reads the environment per request, and the layout injects the result as `window.__SIGHTLINE_ENV__`
  (ff79df0; `src/lib/runtimeConfig.ts`).
- Client code calls `surveyUrl()` or `runtimeConfig()` at use time, never at module scope (ff79df0, `CLAUDE.md`
  "Gotchas").
- `process.env` is read only in `demo.ts`, `runtimeConfig.ts` and `src/proxy.live.ts`. `src/lib/rules.test.ts`
  enforces both rules (#38, #39).
- The hosted demo is the one build-time switch, through `staticDemo()`
  ([ADR-0008](0008-the-hosted-demo-replays-a-recorded-tape.md)).

## Consequences

- Good: one image deploys to any origin (README).
- Bad: the layout has to stay dynamic. It does that through its `headers()` call, not `force-dynamic` (#28, "Changes to
  the live build").

## When to revisit

Not recorded.

## Sources

- Commit ff79df0, `CLAUDE.md` "Gotchas" (the original rule, citing smk762/argus-studio#56).
- smk762/argus-studio ADR-0001, "Resolve config per request; never bake it into the client bundle".
- smk762/argus-sightline#1, #28, #38, #39.
- README, configuration section.
