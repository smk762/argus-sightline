# INVARIANTS.md — argus-sightline

What must never happen in this repo, and the check that catches it. Each row names its check, so a failing test
names its row: fix the change, not the test. Add a row with every new check; a rule no check fully covers stays in
CLAUDE.md's "Must never happen (gaps)" until one does. Tests are vitest files in `src/lib/` (component tests sit beside their component); CI is `.github/workflows/`.

| Never | Enforced by |
|---|---|
| The demo tape (`public/data-tape/`) holds anything but public data (USGS 3DEP), such as a client's survey | `src/lib/tapeProvenance.test.ts:52-111`: every input in `inputs.json`, each step's request and `job.json` is a file of an allowlisted public dataset; the Makefile's source and tile match |
| `runStep` POSTs to a read-only server (`/health.read_only`) | live: `src/lib/surveyApi.test.ts:90-148`; hosted demo: `src/lib/static.test.ts:102` |
| `src/lib/generated/survey.ts` is hand-edited | CI `npm run wire:check` (`.github/workflows/ci.yml:30-31`; `make check`) |
| `docs/survey/` is hand-edited | `src/lib/sync.test.ts:63-77` (pinned hashes, no unpinned file) |
| Imported docs carry a private IP, a home path or an email address | the suite's opsec gate (`@dragonhound/argus-cortex/opsec`, with the `OPSEC_DENYLIST` secret; it also refuses host paths, `user@host` and denylisted terms): `src/lib/opsec.test.ts` on the committed docs in CI, `scripts/docs-pull.mjs` at import. An image with any metadata (EXIF, XMP, IPTC, text, a colour profile) is refused at both (`scripts/image-opsec.mjs`, `src/lib/docsPull.test.ts`); its pixels are not checked. The package is pinned exactly; the owner approved it on 2026-12-28 for this gate, and on 2026-12-30 as a runtime dependency (ADR 0013, #124) |
| Config is read at client module scope (call `surveyUrl()` at use time) | `src/lib/rules.test.ts:40-43`; `process.env` readers pinned at `:45-48` |
| Code branches on runtime state instead of `staticDemo()` | `src/lib/rules.test.ts:45-48` (no new env switch), `:100-127` (no branch on `location.host*` or the hosted domain; the tape is named only in `demo.ts` and the static page list, reached only through `staticApi.ts`, and every hand-off in `surveyApi.ts` sits under `staticDemo()`) |
| `geo.ts` lengths or areas feed a deliverable (they are approximate, for drawing) | `src/lib/rules.test.ts:52-55` (who may call `lineLength`/`ringArea`) |
| A map shortcut fires in an editable target (Backspace in a field undoes a vertex) | `src/lib/rules.test.ts:59-63` (page-wide key listeners call `isEditable()`) |
| A forced re-ingest sends datum, crop or pipeline settings the panel hides (or silently drops the job's recorded ones) | `src/lib/rules.test.ts` ("a forced re-ingest sends only what the panel shows"); `src/lib/reingest.test.ts` (settings read back from `job.json`, the rest listed as unrecovered) |
| The CSP loosens (`'unsafe-inline'`, no nonce, a page without CSP) | `src/lib/csp.test.ts:5`, `src/lib/pagesCsp.test.ts:5,16`, `scripts/check-static.mjs` (`pageProblems`) |
| The tape's recorded HTML runs a script or leaves its sandbox (it has no CSP `<meta>`; `_headers` gives the tape `default-src 'none'; sandbox`, and a root tape URL would give that to every page) | `scripts/check-static.mjs` (`tapePageProblems`, `tapeHeaderProblems`; CI `build:pages`), `scripts/csp.mjs` (`sameOriginTape` refuses the root); tests in `src/lib/checkStatic.test.ts`, `src/lib/pagesCsp.test.ts` |
| The static export ships an API route or points at an API | `scripts/check-static.mjs:25,35-36` (CI `build:pages`, `ci.yml:38`) |
| `vendor/dh/` is edited | CI `dh-shared` (`ci.yml:40-54`), with the published checker, never the vendored copy a change could edit (`src/lib/workflows.test.ts`); `public/dh-theme.js` copy: `src/lib/shared.test.ts:42` |
| A dependency beyond next/react/maplibre-gl/three/copc/laz-perf/marked/@dragonhound/argus-cortex is added without asking | `src/lib/rules.test.ts:21-26` |
| Dead code lands: a file, export or dependency nothing uses | CI `npm run knip` (`ci.yml`; `make check`), configured in `knip.json` |
| A server-side proxy to the API (the browser calls it directly, over CORS) | `src/lib/rules.test.ts:30-36` (no route but the docs images, no rewrites) |
| The lockfile is re-resolved from scratch (npm 10 crashes on vitest 4's optional peers; it was seeded from argus-studio's, so start from an existing lock) | `npm ci` (`ci.yml:29`) refuses a lock out of step with `package.json`; CI `lock-drift.yml` (`scripts/lock-drift.mjs`, `make lock-check`) fails a PR whose lock moves more than 60 entries against its base, or changes `lockfileVersion`, unless labelled `deps:lock` |
| `make up` starts the survey API beyond loopback while it runs steps (it has no authentication) | `scripts/survey-guard.mjs` on `docker compose config`, before `make up` and `make up-published`; `src/lib/surveyBind.test.ts`. The survey service's start wrapper also refuses that pair for a plain `docker compose up`. Both read the setting's old name too, and refuse if either name turns steps on |
| The UI's container shares a network with the survey API, which has no authentication | `src/lib/surveyBind.test.ts` ("compose.yaml's networks") |
| A container gets a mount outside the checkout, a variable mount with no default, the suite settings file or a suite group | `src/lib/compose.test.ts` |
| A workflow's top-level token can write (a job that needs more asks for it), or a push to `main`/`dev` cancels an earlier commit's CI run | `src/lib/workflows.test.ts` |
| The hosted demo, driven at random, logs an error or 4xx/5xx, shows a step with no single status or a blocked one with no reason, hides an assumed datum, shows `undefined`, `NaN` or `null`, puts the progress ring outside 0–100%, marks two strip links current, loads or sends anything off the origin, sends anything but GET or HEAD, or has an unsafe link or off-origin image in the survey docs | `bombadil/spec.ts` (CI `bombadil`) |
| A manual Pages deploy publishes a branch other than `dev` or a release tag | `src/lib/workflows.test.ts` (`pages.yml`'s job `if`) |
| A release section of `CHANGELOG.md` names a change type twice (the release notes take the first) | `src/lib/changelog.test.ts` |
| A release tag publishes an image or a GitHub Release for a commit no push run of CI passed on | the gate step in `release.yml`'s `verify`; `src/lib/workflows.test.ts` |
| A new violation of an argus-ci suite rule, or a `.suite-rules-baseline.json` that grows | CI `suite-rules` (`suite.yml`); the committed, empty baseline and the call are held by `src/lib/workflows.test.ts` |
| `main` gets ahead of `dev`, a PR into `main` comes from anywhere but `dev`, or a branch carries a main-only commit | CI `branch-rules` (`branch-rules.yml`, argus-ci's); the call is held by `src/lib/workflows.test.ts` |
