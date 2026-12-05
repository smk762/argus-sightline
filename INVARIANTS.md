# INVARIANTS.md — argus-sightline

What must never happen in this repo, and the check that catches it. Each row names its check, so a failing test
names its row: fix the change, not the test. Add a row with every new check; a rule no check fully covers stays in
CLAUDE.md's "Must never happen (gaps)" until one does. Tests are vitest files in `src/lib/`; CI is `.github/workflows/`.

| Never | Enforced by |
|---|---|
| The demo tape (`public/data-tape/`) holds anything but public data (USGS 3DEP), such as a client's survey | `src/lib/tapeProvenance.test.ts:52-111`: every input in `inputs.json`, each step's request and `job.json` is a file of an allowlisted public dataset; the Makefile's source and tile match |
| `runStep` POSTs to a read-only server (`/health.read_only`) | live: `src/lib/surveyApi.test.ts:72-106`; hosted demo: `src/lib/static.test.ts:102` |
| `src/lib/generated/survey.ts` is hand-edited | CI `npm run wire:check` (`.github/workflows/ci.yml:23-24`; `make check`) |
| `docs/survey/` is hand-edited | `src/lib/sync.test.ts:63-77` (pinned hashes, no unpinned file) |
| Imported docs carry a private IP, a home path or an email address | opsec gate in `scripts/docs-pull.mjs:43,79-84`, at import time only |
| Config is read at client module scope (call `surveyUrl()` at use time) | `src/lib/rules.test.ts:40-43`; `process.env` readers pinned at `:45-48` |
| Code branches on runtime state instead of `staticDemo()` | `src/lib/rules.test.ts:45-48` (no new env switch), `:100-127` (no branch on `location.host*` or the hosted domain; the tape is named only in `demo.ts` and the static page list, reached only through `staticApi.ts`, and every hand-off in `surveyApi.ts` sits under `staticDemo()`) |
| `geo.ts` lengths or areas feed a deliverable (they are approximate, for drawing) | `src/lib/rules.test.ts:52-55` (who may call `lineLength`/`ringArea`) |
| A map shortcut fires in an editable target (Backspace in a field undoes a vertex) | `src/lib/rules.test.ts:59-63` (page-wide key listeners call `isEditable()`) |
| A forced re-ingest sends datum, crop or pipeline settings the panel hides (or silently drops the job's recorded ones) | `src/lib/rules.test.ts` ("a forced re-ingest sends only what the panel shows"); `src/lib/reingest.test.ts` (settings read back from `job.json`, the rest listed as unrecovered) |
| The CSP loosens (`'unsafe-inline'`, no nonce, a page without CSP) | `src/lib/csp.test.ts:5`, `src/lib/pagesCsp.test.ts:5,16`, `scripts/check-static.mjs:34` |
| The static export ships an API route or points at an API | `scripts/check-static.mjs:25,35-36` (CI `build:pages`, `ci.yml:30`) |
| `vendor/dh/` is edited | CI `dh-shared` (`ci.yml:35-43`); `public/dh-theme.js` copy: `src/lib/shared.test.ts:42` |
| A dependency beyond next/react/maplibre-gl/three/copc/laz-perf/marked is added without asking | `src/lib/rules.test.ts:21-26` |
| A server-side proxy to the API (the browser calls it directly, over CORS) | `src/lib/rules.test.ts:30-36` (no route but the docs images, no rewrites) |
| The lockfile is re-resolved from scratch (npm 10 crashes on vitest 4's optional peers; it was seeded from argus-studio's, so start from an existing lock) | `npm ci` (`ci.yml:22`) refuses a lock out of step with `package.json`; CI `lock-drift.yml` (`scripts/lock-drift.mjs`, `make lock-check`) fails a PR whose lock moves more than 60 entries against its base, or changes `lockfileVersion`, unless labelled `deps:lock` |
