# CLAUDE.md — argus-sightline

This file holds only what no check catches. Rules a check enforces are in [INVARIANTS.md](INVARIANTS.md): a failing
test there names its row. Decisions and their reasons are in [docs/adr/](docs/adr/README.md); read the relevant one
before reversing a decision. How a module works is in its header comment. Usage lives in [README.md](README.md).

## What this is

A Next.js 16 / React 19 / Tailwind v4 client for the **argus-survey** API (:8107, repo `../argus-survey`). It is the full-feature demo and workspace for that package. argus-studio (`../argus-vision-demo`) links to it rather than embedding it. **No processing, datum logic or file paths here.** The server is the authority; this UI names inputs under `ARGUS_SURVEY_DATA_DIR` (as `/inputs` lists them), runs steps over SSE, and renders `job.json` plus the API's derived map views. The UI port is **3107**.

## Argus suite
<!-- argus-suite: keep this block; argus-ci checks for it -->
This repo is part of the Argus suite. The suite map below lists every sibling and what it owns; check it before
building something a sibling may already do. **On every release, update this repo's row and capabilities in
argus-cortex's SUITE.md** (a PR to argus-cortex in the same release).

@../argus-core/SUITE.md

Not checked out? Read https://github.com/smk762/argus-cortex/blob/dev/SUITE.md

## Must never happen (gaps)

Rows no check fully covers yet; they need a check, not more prose. When one closes, move its row to INVARIANTS.md
with its first cell unchanged. The rows a check enforces (which ADRs cite as `CLAUDE.md` "Must never happen") are all
in INVARIANTS.md. A rule about code shape can instead go in argus-ci's suite-rules catalogue (smk762/argus-ci#16).

| Must never happen | Enforced by |
|---|---|
| Processing, datum logic or file paths in the UI: the server is the authority, and inputs are names from `/inputs` | **Partial**: `src/lib/rules.test.ts:72-98`: trig only in `geo.ts`, EPSG codes only in the chips/presets/kit/refusal files and no projection definition, product data decoded only in `PointView.tsx`, no absolute server path literal. A shape check: a breach outside those patterns needs review |

## Layout

- `src/lib/` holds the pure logic (vitest); `src/components/workspace/` the job workspace, one panel per step under `panels/`.
- Wire types are generated from survey's pinned schema (`scripts/wire-types.mjs` says how). When argus-survey's models
  change: `argus-survey schema` there, `make wire-local` here, then fix what tsc reports. A `"tag": "local"` pin is for
  unreleased work only.
- The wire pin, the demo record, the README's demo table and the imported docs (`docs/survey/`) all describe one
  survey `dev` commit (argus-sightline#7, #23; `src/lib/sync.test.ts`, `scripts/demo-record.mjs`, `scripts/docs-pull.mjs`).

## Gotchas

- Config is read per request (studio#56; `src/lib/runtimeConfig.ts`).
- MapLibre is 6.x, bundled from npm, while argus-survey stays on 5.x for its CDN (ADR 0011; `scripts/copy-wasm.mjs`
  for its worker).
- Port 3000 is often taken locally (argus-studio, argus-cull); this UI uses 3107 (`compose.yaml`).

## Web platform guidance

Frontend work here follows Modern Web Guidance (GoogleChrome/modern-web-guidance). In Claude Code it is the `modern-web-guidance` plugin skill; elsewhere, run `npx modern-web-guidance@latest install`. Search it before building a UI pattern. House exceptions:

- **Reduced motion is per rule, never global.** Wrap decorative animation in `@media (prefers-reduced-motion: no-preference)`. Progress indicators (`.sweep`, `Spinner`) slow down under `reduce` rather than stop. MapLibre already skips its camera animations under `reduce`.
- **Long loops yield** through `yieldToMain()` (`src/lib/yieldToMain.ts`, `scheduler.yield` with a `setTimeout` fallback) on a 50 ms budget.
- `legacy-scan src` was clean at adoption (2026-11-12), so there are no skipped findings to record.

## The hosted demo (sightline.dragonhound.dev)

Two builds from one tree (`next.config.ts`): `npm run build` is the live standalone server, and `make pages` is a pure
static export that replays the recorded tape in `public/data-tape/` and calls no API. Branch on `staticDemo()`
(`src/lib/demo.ts`), never on runtime state; live-only files are named `*.live.ts`; `surveyApi.ts` hands every call to
`staticApi.ts` in the demo. The export's CSP is `scripts/csp.mjs` and `scripts/check-static.mjs` checks the build.
`vendor/dh/` is dh-shared, vendored unchanged; the demo uses its family strip and `dh-theme.js`, but the UI keeps its
own palette.

## Setup

`make install` runs `npm ci` in the pinned Node image. With Node on the host: `npm ci`.

## Checking a change

`make check` and `make build`, then drive it in headless Chrome. The browser setup, recording the tape and the hosted demo's browser check are in [docs/runbook.md](docs/runbook.md).

## Conventions

- Publishing (GitHub, GHCR) is the owner's (smk762) job. Branch rules are under Branches below.
- The allowed dependencies are listed in INVARIANTS.md; a new one needs the owner's agreement first (ADR 0013).

## Branches

`dev` is the default branch and the base for every PR. Cut feature branches from `origin/dev` and bring them up to date by merging `origin/dev`, never `main`. Never push work to `main` or open a PR against it, except the release PR from `dev`: `main` must never be ahead of `dev`, with one exception. A release fast-forwards `main` to a `dev` commit that passed CI (`git push origin origin/dev:main`), then tags it. If `main` is protected, the release is a reviewed PR from `dev` into `main`, and merging it leaves a merge commit on `main` alone. That merge commit is the one exception to the rule: it leaves `main` one commit ahead of `dev` with an identical tree. Leave it there and don't merge `main` back into `dev`. Anything else on `main` that `dev` lacks is a mistake (`git diff origin/dev origin/main` must be empty). Once `main` carries such a commit it can't be fast-forwarded, so later releases are PRs too.
