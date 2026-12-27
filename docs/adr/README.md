# Architecture decision records

argus-sightline's own decisions, one per file, in the MADR format that
[cortex ADR-0001](https://github.com/smk762/argus-cortex/blob/dev/docs/adr/0001-record-architecture-decisions.md) sets
out. Suite-wide decisions live in [argus-cortex's `docs/adr/`](https://github.com/smk762/argus-cortex/tree/dev/docs/adr).
Sightline's records build on these:

- [cortex ADR-0002](https://github.com/smk762/argus-cortex/blob/dev/docs/adr/0002-share-code-through-cortex-and-talk-over-http.md):
  share code through argus-cortex; talk across repos over HTTP.
- [cortex ADR-0005](https://github.com/smk762/argus-cortex/blob/dev/docs/adr/0005-dev-is-the-default-branch-main-only-takes-releases.md):
  `dev` is the default branch; `main` only takes releases.
- [cortex ADR-0006](https://github.com/smk762/argus-cortex/blob/dev/docs/adr/0006-ci-through-argus-ci-reusable-workflows-pinned-at-v1.md):
  CI through argus-ci's reusable workflows, pinned at `@v1`.
- [cortex ADR-0009](https://github.com/smk762/argus-cortex/blob/dev/docs/adr/0009-containers-read-a-root-owned-group-readable-suite-file.md):
  containers read the suite file from a directory mount. Survey reads no suite setting, so `compose.yaml` mounts none.
- [argus-ci ADR-0007](https://github.com/smk762/argus-ci/blob/dev/docs/adr/0007-demos-deploy-through-pages-deploy-production-from-release-tags.md):
  hosted demos deploy through `pages-deploy`, production from release tags (`.github/workflows/pages.yml`).

Several follow argus-studio's, which Sightline copied: its
[ADR-0001](https://github.com/smk762/argus-studio/blob/dev/docs/adr/0001-resolve-config-per-request-never-in-the-bundle.md)
(config per request), [ADR-0002](https://github.com/smk762/argus-studio/blob/dev/docs/adr/0002-the-browser-calls-each-backend-directly.md)
(no API proxy) and [ADR-0005](https://github.com/smk762/argus-studio/blob/dev/docs/adr/0005-generate-wire-types-from-schemas-pinned-at-dev.md)
(pinned wire types).

Start a new record from [`0000-template.md`](0000-template.md) with the next free number, and add it to this table. An
accepted ADR is never edited: a change of mind is a new ADR that supersedes it, and only the old one's `status` and
`superseded-by` change.

The records below were backfilled from `CLAUDE.md` and merged PRs (#67), and accepted by smk762 in #69.

| ADR | Title | Status | Date |
|---|---|---|---|
| [0001](0001-the-survey-api-is-the-authority.md) | The survey API is the authority: no processing, datum logic or file paths in the UI | accepted | 2026-11-08 |
| [0002](0002-the-browser-calls-the-survey-api-directly.md) | The browser calls the survey API directly over CORS; Sightline has no API proxy | accepted | 2026-11-08 |
| [0003](0003-resolve-config-per-request.md) | Resolve config per request; never bake it into the client bundle | accepted | 2026-11-08 |
| [0004](0004-name-the-browsers-api-base-argus-survey-browser-url.md) | Name the browser's API base `ARGUS_SURVEY_BROWSER_URL`, not the suite-wide `ARGUS_SURVEY_URL` | accepted | 2026-11-24 |
| [0005](0005-generate-wire-types-from-surveys-pinned-schema.md) | Generate the wire types from argus-survey's schema, pinned by commit | accepted | 2026-11-08 |
| [0006](0006-move-everything-that-records-survey-together.md) | Keep one sync record of survey's `dev` HEAD, and move everything that records it in one PR | accepted | 2026-11-13 |
| [0007](0007-import-surveys-docs-and-render-them-here.md) | Import survey's docs at the pinned commit and render them in Sightline | accepted | 2026-11-14 |
| [0008](0008-the-hosted-demo-replays-a-recorded-tape.md) | Publish the hosted demo as a static export that replays a recorded survey job | accepted | 2026-11-15 |
| [0009](0009-the-tape-holds-only-public-data.md) | The demo tape holds only public data | accepted | 2026-11-15 |
| [0010](0010-a-strict-csp-nonces-live-hashes-in-the-export.md) | A strict CSP: per-request nonces in the live build, hashes in the static export, no Trusted Types | accepted | 2026-11-12 |
| [0011](0011-bundle-maplibre-6-and-serve-its-worker-same-origin.md) | Bundle MapLibre 6 from npm and serve its worker from this origin | accepted | 2026-11-17 |
| [0012](0012-stockpiles-and-change-default-to-the-dsm.md) | Stockpile volume and change default to the DSM | accepted | 2026-11-08 |
| [0013](0013-ask-before-adding-a-dependency.md) | Ask before adding a runtime dependency beyond a fixed list | accepted | 2026-11-08 |
| [0014](0014-update-the-lockfile-only-from-an-existing-lock.md) | Update the lockfile only from an existing lock, never re-resolve it from scratch | accepted | 2026-11-08 |
| [0015](0015-vendor-dh-shared-unchanged.md) | Vendor the dragonhound shared layer unchanged, and keep Sightline's own palette | accepted | 2026-11-15 |
| [0016](0016-a-forced-re-ingest-shows-and-sends-the-jobs-recorded-settings.md) | A forced re-ingest shows every setting it sends, seeded from what the job recorded | accepted | 2026-11-30 |

`0000-template.md` is the template, not a decision.
