---
status: accepted
date: 2026-11-08
deciders: [smk762]
supersedes: []
superseded-by: []
tags: [dependencies]
---

# 0013. Ask before adding a runtime dependency beyond a fixed list

## Context and problem

Sightline is a thin client ([ADR-0001](0001-the-survey-api-is-the-authority.md)), and most of its frontend work is
agent-assisted (#3). The first version set a fixed list of dependencies and asked to be consulted before any other
(ff79df0, `CLAUDE.md` "Conventions"). The reasoning behind the list is not recorded.

## Decision drivers

- Not recorded beyond the rule itself (ff79df0, `CLAUDE.md` "Conventions").

## Considered options

Not recorded.

## Decision

- `package.json`'s `dependencies` are limited to next, react (with react-dom), maplibre-gl, three, copc, laz-perf,
  marked and `@dragonhound/argus-cortex`. Adding another needs the owner's agreement (ff79df0, `CLAUDE.md` "Conventions"; `CLAUDE.md` "Must never happen").
- Two were added since. `marked` was agreed for the survey docs page
  ([ADR-0007](0007-import-surveys-docs-and-render-them-here.md); #7 split comment, #24). `@dragonhound/argus-cortex`,
  the suite's shared TypeScript, was agreed on 2026-12-30 to read the step event stream (smk762/argus-ci#245).
- `src/lib/rules.test.ts` fails on a dependency outside the list. It checks `dependencies` only, not
  `devDependencies` (#39; `src/lib/rules.test.ts`, "dependencies").

## Consequences

- Good: a new dependency is a visible decision. The docs page waited for one (#7 split comment).
- Bad: some features wait on sign-off. The docs page was deferred partly for that reason (#7 split comment).

## When to revisit

Not recorded.

## Sources

- Commit ff79df0, `CLAUDE.md` "Conventions" (the original rule).
- smk762/argus-sightline#3 (agent-assisted frontend work).
- smk762/argus-sightline#7 split comment (the docs page needs a rendering dependency and the owner's sign-off), #24
  (`marked` agreed).
- smk762/argus-sightline#39 (the dependency check in `rules.test.ts`).
- smk762/argus-ci#245 and argus-cortex ADR-0021 (the suite's web UIs share TypeScript through one npm package).
