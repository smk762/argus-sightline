---
status: accepted
date: 2026-11-12
deciders: [smk762]
supersedes: []
superseded-by: []
tags: [security, csp]
---

# 0010. A strict CSP: per-request nonces in the live build, hashes in the static export, no Trusted Types

## Context and problem

The layout inlines two scripts: the theme boot and the runtime config
([ADR-0003](0003-resolve-config-per-request.md)). A strict CSP needs a nonce or a hash for each (#3, "Where it would
help"). The static export has no server to mint a nonce ([ADR-0008](0008-the-hosted-demo-replays-a-recorded-tape.md)).

## Decision drivers

- #3 (adopting Modern Web Guidance) lists a strict CSP for the two inline scripts among its items; #5 carries it out.
- Operator-set strings (the basemap attribution) reach MapLibre's `innerHTML`, so inline event handlers must be
  blocked (#26).
- The API and basemap origins are runtime config, so they can't be listed at build time (#5).

## Considered options

1. **A nonce CSP in the live build and a hash CSP in the export.** Chosen (#5, #28).
2. **Trusted Types, as in argus-cull.** Not adopted: MapLibre writes its controls through `innerHTML`, and the docs
   render through `dangerouslySetInnerHTML` (#28, "Guards").

## Decision

- Live: `src/proxy.live.ts` sends a per-request nonce: `script-src 'nonce-…' 'strict-dynamic' 'wasm-unsafe-eval'
  'report-sample'`, `object-src 'none'`, `base-uri 'none'`, `frame-ancestors 'none'` (#5; `src/lib/csp.ts`). Styles,
  images and connections are left open (#5). `worker-src` is `'self'` since MapLibre 6
  ([ADR-0011](0011-bundle-maplibre-6-and-serve-its-worker-same-origin.md); #41).
- A new inline `<script>` takes `nonce` from `headers().get("x-nonce")` (`CLAUDE.md` "Gotchas").
- `ARGUS_SIGHTLINE_CSP=report-only|off` relaxes enforcement for an operator (#5).
- Export: `scripts/csp.mjs` writes each page's inline-script hashes into a `<meta>`, and `_headers` sets
  `frame-ancestors` and a sandboxed policy on the tape's files (#28). The one extra script source is Cloudflare Web
  Analytics, which the edge injects (#48).
- `src/lib/csp.test.ts`, `src/lib/pagesCsp.test.ts` and `scripts/check-static.mjs` fail if the policy loosens
  (`CLAUDE.md` "Must never happen").

## Consequences

- Good: the maplibre attribution advisory was not exploitable as deployed, because the CSP blocks inline handlers (#26).
- Bad: no Trusted Types, so DOM sinks rely on the sanitizers in `runtimeConfig.ts` and `surveyMarkdown.ts` (#26, #24).
- Bad: each new script origin is a policy change, and an edge-injected script fails until it is added (#48).

## When to revisit

Not recorded.

## Sources

- smk762/argus-sightline#3, #5 (Modern Web Guidance; the nonce CSP).
- smk762/argus-sightline#26 (the attribution advisory and the CSP's part in it).
- smk762/argus-sightline#24 (the docs renderer drops raw HTML).
- smk762/argus-sightline#28 (the hash CSP, and why there are no Trusted Types).
- smk762/argus-sightline#41 (`worker-src`), #48 (Cloudflare Web Analytics).
- `CLAUDE.md` "Gotchas", "The hosted demo" and "Must never happen".
