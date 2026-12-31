# Changelog

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

### Added
- CI drives the hosted demo's export with Bombadil and checks `bombadil/spec.ts` in every state; a violation fails CI (#107).

### Changed
- `compose.yaml` leaves `ARGUS_SURVEY_ALLOW_PROCESS` at `0` unless `.env` opts in. Copy `.env.example` to run steps in the local demo, including `make tape` and `make demo-record`. The API has no authentication, and CORS does not stop a cross-origin simple POST.
- Synced to argus-survey `a911c24` (from 0.5.0, `202f8c6`): the pin, the imported docs, the demo record, the README's demo table and the hosted demo's tape. The wire schema is the same.
- `compose.yaml` puts the UI's container on its own `ui` network, so it can't reach the survey API's network. A compose override that reaches the UI from another network, such as a reverse proxy, must join `ui`.
- The opsec gate on the imported survey docs is the suite's shared one (`@dragonhound/argus-cortex/opsec`), and CI now runs it over the committed docs with the `OPSEC_DENYLIST` secret (#124).
- A step's event stream is read with argus-cortex's npm package (`@dragonhound/argus-cortex/sse`) instead of a copy here (smk762/argus-ci#245). A complete final event now counts even with no blank line after it; one cut off part-way is still ignored.

### Fixed
- Branch rules run on every pull request, including one whose base is neither `dev` nor `main`.
- The compose mount check reads quoted keys, `key :` spacing, a dash alone on a sequence line, and a `}` after a short-form separator.
- `survey-drift.yml`'s test runs only that step's script, and its `gh`/`jq` stubs honour the filters the workflow passes.
- Map drawing keeps vertices already placed when `finishDrawing` is a new function.
- The hosted demo's tape lookups ignore inherited Object properties such as `constructor`.
- Bombadil's spec skips `job.json` when the URL has no job id, and a blocked step with no title no longer counts as explained.
- The workflow suite-rules check matches the pinned argus-ci caller with a literal regular expression.
- A link in the imported survey docs that climbs out of the repo with `%2e%2e`, a backslash, a query, a trailing space, or a full GitHub URL holding `..` is dropped, as a plain `../` already was. None of the imported docs has one.
- After a re-run of only some surfaces at another resolution, the Surfaces panel and its "Made with" give each surface's own grid. argus-survey now keeps the records of the surfaces that run left alone, and they would have shown the last run's grid.
- `make docs-pull` refuses an image that carries metadata (EXIF, XMP, IPTC, comments, text or a colour profile), and CI checks the committed ones. Only the Markdown was checked before. None of the imported docs has an image today.

## [0.3.0] - 2026-12-27

### Changed
- **Synced to argus-survey 0.5.0** (`202f8c6`, from `340f302`): the wire pin and generated types, the imported docs, the demo record, the README's demo table and the hosted demo's tape. The console shows a step that failed as failed (survey 0.4.0 added that state), and re-ingesting a job warns that it clears every earlier result, as survey now does. Survey's own viewer is retired, so its screenshot is gone from the docs.
- **Run some volumes again.** If you re-ran surfaces for only some of them at another resolution, an older argus-survey could work out volumes, cut/fill and change on the wrong grid, with no error. 0.5.0 fixes it; [survey's changelog](https://github.com/smk762/argus-survey/blob/v0.5.0/CHANGELOG.md) says how to get a clean report.
- **`compose.yaml` runs `argus-survey:0.5.0`** by default instead of `latest`, and needs 0.5.0 or later. If `SURVEY_IMAGE` in your `.env` names an older image, or `../argus-survey` is an older checkout, update it: it ignores the settings below without a message, so it is read-only and refuses this UI's origin.
- `SURVEY_ALLOW_PROCESS` and `SURVEY_CORS_ORIGINS` are now `ARGUS_SURVEY_ALLOW_PROCESS` and `ARGUS_SURVEY_CORS_ORIGINS`, as in argus-survey (smk762/argus-cortex#409). An `.env` with the old names still works, and the new name wins when both are set. The survey container gets only the new names. A compose override that sets an old name on the survey container should use the new one.
- dh-shared 1.2.14: the hosted demo's family strip lists Proof and vramstoker (which was Iris).
- **Breaking:** the API base the browser uses is now `ARGUS_SURVEY_BROWSER_URL` (was `ARGUS_SURVEY_URL`), in the image, `compose.yaml` and `.env.example`. argus-cortex 0.16 made `ARGUS_SURVEY_URL` the suite-wide address *servers* use to reach argus-survey (`http://survey:8107`), and a host that set it would have handed the browser an address it can't reach (smk762/argus-cortex#209). To migrate, rename the variable wherever you set it for this UI (`.env`, `docker run -e`, a compose file). A value that is a path (starts with one `/`, such as `/api/survey`) is still read under the old name, with a deprecation warning. Any other value under the old name is ignored by the UI, with a warning that names the variable, and the browser gets the default `http://localhost:8107`. An empty `ARGUS_SURVEY_URL` no longer means same origin: set `ARGUS_SURVEY_BROWSER_URL=` for that. `make demo-record` and `make tape` call the API from Node, which is the suite-wide meaning, so they still read `ARGUS_SURVEY_URL`.
- CI calls argus-ci at its `v1.0.0` release, pinned by commit SHA, instead of the moving `@v1` tag; Dependabot proposes each later argus-ci release as a PR.
- Dependabot waits seven days before proposing a GitHub Actions release, and every other third-party action is pinned to the commit its major tag names.
- `make up` and `make up-published` refuse to start a stack that publishes the survey API beyond loopback while `ARGUS_SURVEY_ALLOW_PROCESS=1`: the API has no authentication, so anyone who could reach it could run steps. Set `ARGUS_SURVEY_ALLOW_PROCESS=0` for a browse-only deployment. The survey container's start command refuses the same pair, so a plain `docker compose up` doesn't get round it. To run steps behind an authenticating proxy, keep `SURVEY_BIND` on loopback.
- A manual run of the Pages deploy deploys only `dev` or a release tag, never another branch.
- CI cancels an older run only on a pull request; every push to `main` or `dev` runs to the end. Its `dh-shared` check runs the checker published beside the manifest, not the vendored copy a change could edit.
- `survey-drift.yml` grants `issues: write` to its job alone; every workflow's top-level token is read-only.

### Added
- The hosted demo serves `robots.txt` and `sitemap.xml`; the sitemap lists each page's canonical link.
- The hosted demo deploys itself: `.github/workflows/pages.yml` publishes the demo and checks the live site serves that build. A `v*` tag deploys production, and only once CI has passed on the tagged commit; every `dev` commit that passes CI deploys to staging (`noindex`).
- The hosted demo has Open Graph and Twitter card tags and a canonical link on every page.
- The hosted demo's CSP allows the Cloudflare Web Analytics script, which Cloudflare adds at the edge.
- `compose.yaml` labels the survey container for the suite directory (smk762/argus-cortex#212): `argus.peer: survey`, `argus.service: argus-survey`, `argus.health: /health` and `argus.port: "8107"`, with `ARGUS_PEER=survey` in its environment, as argus-survey's own compose file does. argus-iris's agents read the labels; nothing else does. The UI and the one-shot `kit` job carry none. A survey image built before argus-cortex 0.16's health contract is listed with its health marked off contract.
- `docs/adr/`: architecture decision records in the suite's MADR format (argus-cortex ADR-0001), with an index and the template. Sixteen records backfilled from `CLAUDE.md` and merged PRs, each citing its sources, accepted in smk762/argus-sightline#69 (smk762/argus-sightline#67).

### Fixed
- "Ingest only" waits on the same checks as the panel's other run button; the surface volume base isn't offered without a raster, and empty column names are dropped; the demo card and the doctor panel stop loading when the API fails; a cyclic COPC hierarchy can't loop the point view, which now releases its WebGL context when closed; the stockpile truth check applies only to the kit's two epochs; values that round to zero no longer read "-0.0".
- The map no longer stays on "loading" when adding a layer throws.
- The list of point clouds to re-ingest no longer shrinks to nothing in a short window.
- Every step asks the server again whether it is read-only, so restarting survey with steps turned on or off no longer needs a page reload.
- Tooling: `scripts/check-static.mjs` checks the tape's recorded HTML too (no script, no API reference) and that `_headers` sandboxes the tape, and `scripts/csp.mjs` refuses a tape URL at the site root, which would have sandboxed every page.
- Replacing an ingested job's cloud shows the Datums and Core pipeline settings again, filled from the job's recorded datum, operation, crop and grid. They were hidden once the job had an ingest record, yet the request still sent them, so a re-ingest silently fell back to the form's defaults; anything the last run used that can't be read back is named in a warning.
- Cut/fill no longer runs over the whole design when "Draw on map" has nothing drawn or "Polygon file" has no file: the run waits for a polygon, and "Whole design" is the only way to send none.
- The 3D view tears down the previous cloud when the current job has none (another job, or a product gone during re-ingest), instead of leaving another job's points on screen as this one's.
- The warning about a malformed `ARGUS_SURVEY_BROWSER_URL` names the variable, not its value, which can carry credentials.
- A drawn cut/fill or volume zone counts only when it closes into a ring with area. An empty drawing, or one with fewer than three distinct corners, sent a degenerate polygon while the form showed a zone; the run now waits for a real one.
- Tooling: `scripts/check-static.mjs` reports a broken tape (no views or products, a file that isn't JSON, a missing view) instead of crashing before printing its problems; `scripts/lock-drift.mjs` refuses a `--max` that isn't a whole number rather than passing every lock; `scripts/record-tape.mjs` keeps the previous tape when a recording fails part way; and the hosted demo's browser check serves `out/` through `scripts/serve-out.mjs`, which stays inside `out/`, answers a bad request instead of dying, and sends 416 for a range outside the file.
- Heading anchors in the imported survey docs are built from the heading's rendered text, as GitHub builds them. Emphasis marks, inline tags, image alt text and badge links no longer end up in an anchor, so `#…` links to those headings land.
- Tooling: `scripts/lock-drift.mjs origin/main` compares against `origin/main` (with no `--max`, the ref was ignored and the check used `origin/dev`); `scripts/check-static.mjs` relaxes its port check only for pages under `out/docs/`, not for siblings such as `out/docs.html`; and `scripts/demo-e2e.mjs` finds `out/` when the checkout path contains a space.

### Security
- Dependency updates clear the Dependabot alerts open after 0.2.0 (lockfile refresh within existing ranges, and vitest 4.1.12).

## [0.2.0] - 2026-11-19

### Added
- A hosted demo build (`make pages`, `SIGHTLINE_STATIC=1`): a pure static export that replays one argus-survey job recorded on public USGS 3DEP lidar (`public/data-tape/`, `make tape-data` and `make tape`), with a hash-based CSP on every page (`scripts/csp.mjs`) and a check that the export is static, carries the CSP and has every tape file (`scripts/check-static.mjs`). Running a step replays its recorded console; cut/fill, change and accuracy say what they would need. CI builds it.
- The Dragonhound shared layer (dh-shared 1.2.8, `vendor/dh/`) with a drift check in CI. The hosted demo carries the family strip (`data-dh-site="sightline"`, Sightline's own link marked current since 1.2.5).
- `scripts/demo-e2e.mjs`: the hosted demo in a browser at 1440 and 390 px, light and dark, failing on any console error, failed request or CSP violation (Next.js prefetches cancelled by a navigation do not count).

- A docs page at `/docs/survey`: argus-survey's README and reference docs imported at the synced commit (`make docs-pull`), headed with the survey version and short sha, with GitHub and PyPI links. Links between survey's docs stay on the page; other links open in a new tab, and images are served from this origin. A Docs entry is in the header (#7).
- In-context help to the new reference sections: each step panel to its `docs/steps.md` section, the datum chips to survey's datum rules (an assumed or missing datum to why it's red), the demo's truth rows to the demo kit, the volume base picker to the volume bases, the accuracy class to NVA/VVA, the "Made with" line to what `job.json` records, and a refusal to reading refusals (#23).
- `make check` also fails when a file under `docs/survey/` is not in the sync record.
- README links this UI's row in the suite's [What to run for which UI](https://docs.dragonhound.dev/setup/which-services/#sightline) matrix.
- A check for every rule in CLAUDE.md's "Must never happen" table: the demo tape holds only public data (`tapeProvenance.test.ts`), the live `runStep` sends no POST to a read-only server, shape checks in `rules.test.ts` (no processing, datum logic or file paths in the UI; branch on `staticDemo()`, never runtime state; the dependency allowlist; no server-side proxy), and a lock-drift check (`lock-drift.yml`, `make lock-check`) that fails a PR whose lockfile moves more than 60 entries unless labelled `deps:lock` (#32, #36, #37, #38).

### Changed
- The suite's styling: every UI colour is now a dh-shared token (`vendor/dh/dh-tokens.css`) in light and dark, with the family accent, status inks and system fonts in place of the old orange-and-graphite palette and Geist (whose light-mode orange was 3.6:1 on white). Text meets 4.5:1 and control outlines 3:1 in both schemes; colours that encode data (point classes, raster ramps, map overlays) are unchanged. Light is the default without a saved choice or system preference.
- Light/dark is the family's `dh-theme.js` in both builds: two states with the system as default, shared across `*.dragonhound.dev` by a `dh-theme` cookie when you toggle it. The old three-state toggle and its `localStorage` key are gone.
- The point view frames the cloud on its 1st to 99th height percentile (noise classes left out), so a few far outliers no longer put the camera under the ground.
- `src/proxy.ts` is now `src/proxy.live.ts` and the docs image route `route.live.ts`: routes in the live build only.
- Synced to argus-survey 0.2.0 (`dev` at `340f302`, by way of `8d966b6` and `f4fbc55`): the wire pin and types (`dsm_method` idw|max, `chm_method` max|radius), the imported docs, the demo record, the README's demo table and the hosted demo's tape (#21, #30).
- maplibre-gl 5 → 6.16.0. Its worker is a separate module, copied into `public/` by postinstall and served from this origin, so `worker-src` drops `blob:` in both CSPs (#25).
- The point view walks a paged COPC hierarchy as far as the point budget reaches, instead of stopping at the root page, and shares one laz-perf instance across reloads.
- The release workflow builds the arm64 image on a native arm64 runner instead of under QEMU: each architecture builds and pushes by digest on its own runner, with its own build cache, and a final job tags the merged multi-platform image `X.Y.Z`, `X.Y` and `latest` (an rc tag moves neither `X.Y` nor `latest`). Follows argus-studio#187, whose QEMU arm64 build crashed during `npm ci`.

### Fixed
- The hosted demo's "Open the recorded job" (and the guided demo's start) was a `<button>` inside a link, shown disabled at 45% opacity until the recording loaded, so a page caught early showed a washed-out button. It is a link styled as a button once the job is known, and a disabled button only before.
- On a phone the 3D view's "Colour by" panel covered the Map / 3D points / Split toggle. It now starts collapsed, and in any pane narrower than 42rem it and the map's Layers panel sit below the toggle. Split stacks map over points below `lg`. `demo-e2e` fails if either panel covers the toggle and screenshots Split.
- Map rasters (hillshade, DTM, DSM, CHM, density, change) drew black: MapLibre 5.24 renders an image source resampled `nearest` as black. They resample `linear` now.
- Audit findings: a new job opens in a fresh workspace and a late response for another job is dropped; a failed reload after a successful step is a warning, not a failed step; the map frames each job and keeps layer toggles changed while views reload; truth checks apply only to the kit's stockpile, with each epoch's own tolerance; measure-form defaults follow data that loads after the panel; density and timing bars survive a zero scale; durations just under a second no longer read "1000 ms"; provenance keeps projected coordinates to the centimetre; an SSE stream stopped early is cancelled; read paths check the job id and product kind before the wire.
- The home page no longer scrolls sideways at 320 px.

### Security
- maplibre-gl ≤ 6.4.0's attribution sanitizer can be bypassed (GHSA-jrc7-96c5-q579); this release moves to 6.16.0. `ARGUS_SURVEY_BASEMAP_ATTRIBUTION` is also reduced to text and `http(s)` links before it reaches the map, with a warning when markup is dropped, as defence in depth.

## [0.1.1] - 2026-11-14

### Added
- A release workflow (`.github/workflows/release.yml`): a `v*` tag that matches `package.json` and has a CHANGELOG section publishes `ghcr.io/smk762/argus-sightline` (linux/amd64 and linux/arm64, tagged `X.Y.Z`, `X.Y` and `latest`), then creates the GitHub Release from that section with the `docker pull` line.
- The image has a health check: the home page, which renders without the API.

### Changed
- Follows argus-survey v0.1.0: the wire schema, generated types, sync pins and the demo record are re-synced to the released survey (#16).

## [0.1.0] - 2026-11-13

### Added
- First version: a workspace for argus-survey's whole workflow (ingest → QA → ground → surfaces → contours → volume, cut/fill, change, accuracy, profile → report) over its SSE API, with a live console and the job's provenance log.
- Guided demo on `argus-survey synth --kit` data (`make demo-data`), showing measured against analytic truth for the stockpile, cut/fill and change.
- MapLibre map of the API's derived views with opacity, legends and drawing tools (volume polygons, profile lines); COPC point view (laz-perf + three.js).
- Datum chips (horizontal, vertical, geoid, epoch); an assumed or missing vertical datum shows in red.
- Types generated from argus-survey's `schema/survey-wire.schema.json` (pinned by sha256).
- Runtime config per request (`ARGUS_SURVEY_URL`, `ARGUS_SURVEY_BASEMAP`, `ARGUS_SURVEY_BASEMAP_ATTRIBUTION`, `ARGUS_STUDIO_URL`); light/dark themes; phone layout.
- A strict, nonce-based Content-Security-Policy per request (`src/proxy.ts`; `ARGUS_SIGHTLINE_CSP=report-only|off`).
- Drawing on the map from the keyboard: Enter adds a vertex under a centre crosshair, Shift+Enter finishes, and the HUD has Add centre and Finish buttons.
- Form hints and errors are linked to their inputs (`aria-describedby`, `aria-invalid`) and announced through one polite live region, as is a step's refusal.
- `prefers-reduced-motion` is respected: the decorative pulse stops, and progress indicators slow down rather than stop.
- The point view recolours in chunks that yield to input, and stops rendering while it is hidden.
- "Made with" on every completed step: the argus-survey version, the step's recorded parameters, the tools it ran and the files it wrote, all read from `job.json` (#7).
- Links from each step panel, the datum chips and the demo's truth rows to argus-survey's docs at the synced commit. An assumed or missing vertical datum links to survey's table of refusals (#7).
- A sync record for argus-survey (`schema/pins.json`: `dev` commit, version, docs hashes). `make demo-record` re-measures the README's demo table against a live API, `make check` fails when the pin, the recorded numbers and the README disagree, and a daily workflow opens an issue when survey's `dev` moves past the pin (#7).
- Compose stack with argus-survey (`make up` builds `../argus-survey`); CI runs the wire check, lint, typecheck, tests, build and the image build.

### Fixed
- The compose stack showed OpenStreetMap tiles without OSM's attribution, because compose names OSM's tile URL explicitly (#9).

[Unreleased]: https://github.com/smk762/argus-sightline/compare/v0.3.0...dev
[0.3.0]: https://github.com/smk762/argus-sightline/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/smk762/argus-sightline/compare/v0.1.1...v0.2.0
[0.1.1]: https://github.com/smk762/argus-sightline/compare/v0.1.0...v0.1.1
[0.1.0]: https://github.com/smk762/argus-sightline/releases/tag/v0.1.0
