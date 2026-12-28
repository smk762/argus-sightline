---
status: accepted
date: 2026-11-14
deciders: [smk762]
supersedes: []
superseded-by: []
tags: [docs, survey, security]
---

# 0007. Import survey's docs at the pinned commit and render them in Sightline

## Context and problem

The step panels, datum chips and demo truths need to explain themselves with survey's own reference docs, and #7
asked for a docs page in Sightline with those docs at survey's `dev` HEAD (#7, "What"). Until survey's reference
sections existed, the links went to survey's GitHub source at the pinned commit (#11; #7 split comment).

## Decision drivers

- Docs at the same commit as the wire pin and the demo record
  ([ADR-0006](0006-move-everything-that-records-survey-together.md); #7).
- The opsec gate the suite epic requires on imported docs (#7, "Opsec").
- No new CSP sources (#7, "Acceptance").
- A markdown renderer is a new dependency, which needs the owner's sign-off (#7, split comment).

## Considered options

1. **Import the files and render them with `marked`.** Chosen; `marked` 18.1.0 "a new dependency agreed for this"
   (#24).
2. **react-markdown "or similar".** Named in #7's split comment as an option. Why `marked` was preferred is not
   recorded.
3. **Keep linking to survey's GitHub source.** The interim state in #11, replaced by #24.

## Decision

- `make docs-pull` imports survey's `README.md`, `docs/*.md` and the `docs/img/*` they show into `docs/survey/` at the
  pin, after an opsec gate (private IPs, home paths, emails), and writes a sha256 per file into the pin (#24).
- The gate is the suite's shared one, `@dragonhound/argus-cortex/opsec` (argus-cortex ADR-0021), pinned exactly as a
  dev dependency, which the owner approved on 2026-12-28 (#124, [ADR-0013](0013-ask-before-adding-a-dependency.md)).
  CI runs it over the committed `docs/survey/` with the `OPSEC_DENYLIST` secret (`src/lib/opsec.test.ts`).
  Dependabot updates no npm package here, so the version is bumped by hand.
  `docs/survey/` is never hand-edited (`sync.test.ts`; `CLAUDE.md` "Must never happen").
- `/docs/survey/[[...slug]]` renders them with `marked` (`src/lib/surveyMarkdown.ts`): GitHub heading anchors, links
  between imported files kept on the page, everything else in a new tab, unsafe schemes dropped, raw HTML dropped, and
  images only from this origin. An off-site image renders as a link, or as its link's text inside a link (#24, #68).
- `src/lib/surveyDocs.ts` is the one table of docs links. survey's `tests/test_docs.py` lists every anchor Sightline
  links, so a new anchor needs a PR there too (#23, #24).

## Consequences

- Good: in-context help lands on the matching section, at the tested commit, without leaving the app (#24).
- Good: reading the docs fetches nothing from a third party (#24).
- Bad: off-site images, such as the README's logo and badges, don't show (#24, #68).
- Bad: survey can't rename a linked heading without a matching change here (#23, "Anchor stability").

## When to revisit

Not recorded.

## Sources

- smk762/argus-sightline#7 ("What", "Sync rule", "Opsec", "Acceptance", and the split comment).
- smk762/argus-sightline#11 (links to GitHub source in the interim), #23 (the anchors), #24 (the import and the
  renderer), #68 (linked badges).
- `CLAUDE.md` "Layout" ("Survey docs") and "Must never happen".
