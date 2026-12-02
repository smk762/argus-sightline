---
status: proposed
date: 2026-11-17
deciders: [smk762]
supersedes: []
superseded-by: []
tags: [dependencies, maplibre, security]
---

# 0011. Bundle MapLibre 6 from npm and serve its worker from this origin

## Context and problem

Sightline started on MapLibre 5.x, following argus-survey: "6 is ESM-only; see argus-survey's CLAUDE.md" (ff79df0,
`CLAUDE.md` "Gotchas"). Then GHSA-jrc7-96c5-q579 (CVSS 10) hit every maplibre-gl up to 6.4.0, with no 5.x fix (#25).
Survey's reason for staying on 5.x comes from loading MapLibre from a CDN, where 6.x's module worker can't start from
another origin. Sightline bundles MapLibre from npm, so that reason may not apply here (#25, "Why it hasn't been
done").

## Decision drivers

- A critical advisory with no 5.x backport (#25).
- Sightline bundles MapLibre and serves it from its own origin (#25, #41).
- The strict CSP ([ADR-0010](0010-a-strict-csp-nonces-live-hashes-in-the-export.md); #25, "To do").

## Considered options

1. **Upgrade to 6.x and serve its worker from this origin.** Chosen (#41).
2. **Stay on 5.x behind an attribution sanitizer.** The interim workaround, the advisory's own suggestion (#26).
   Replaced by the upgrade, which clears the audit "and stop[s] depending on that workaround" (#25).

## Decision

- maplibre-gl is on 6.x, bundled from npm, not loaded from a CDN. Upgrades take the newest release at least two weeks
  old (#25, #41).
- 6.x looks for its worker module next to its own bundle, which a bundled chunk is not. `postinstall`
  (`scripts/copy-wasm.mjs`) copies `maplibre-gl-worker.mjs` into `public/` beside `laz-perf.wasm`, and `MapView` calls
  `setWorkerUrl()` before creating the map. The worker is same-origin, so `worker-src 'self'` covers it (#41).
- `scripts/check-static.mjs` fails an export that lacks the worker or `laz-perf.wasm` (#41).
- `sanitizeAttribution` stays as defence in depth: the attribution is operator-supplied HTML that still reaches
  `innerHTML`, and the sanitizer holds with `ARGUS_SIGHTLINE_CSP=off` (#26, #41).

## Consequences

- Good: `npm audit --omit=dev` is clean, and `worker-src` no longer needs `blob:` (#41).
- Bad: Sightline and argus-survey run different MapLibre majors (`CLAUDE.md` "Gotchas"; #41).
- Bad: the worker is a copied file that every build must carry (#41).

## When to revisit

Not recorded.

## Sources

- Commit ff79df0, `CLAUDE.md` "Gotchas" (the original 5.x rule).
- smk762/argus-sightline#25 (the advisory, and why survey's reason may not apply), #26 (the sanitizer), #41 (the
  upgrade, the worker, and keeping the sanitizer).
- `CLAUDE.md` "Gotchas" (MapLibre 6.x).
