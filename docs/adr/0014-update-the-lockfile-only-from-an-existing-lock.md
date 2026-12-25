---
status: accepted
date: 2026-11-08
deciders: [smk762]
supersedes: []
superseded-by: []
tags: [dependencies, lockfile, ci]
---

# 0014. Update the lockfile only from an existing lock, never re-resolve it from scratch

## Context and problem

npm 10's arborist crashes (`edgesOut`) when it resolves vitest 4's optional peers from scratch, so this repo's
`package-lock.json` was seeded from argus-studio's (ff79df0, `CLAUDE.md` "Gotchas"). A lock that is deleted and
regenerated, when that happens to succeed, passes `npm ci` but moves every transitive version without notice (#37).

## Decision drivers

- A from-scratch resolve crashes, or moves the whole tree (ff79df0; #37).
- `npm ci` catches only a lock out of step with `package.json` (#37).

## Considered options

1. **A CI check on how many lock entries a PR moves.** Chosen (#42).
2. **A vitest that pins `lockfileVersion` and a few sentinel transitive versions.** Considered in #37. The chosen
   check pins `lockfileVersion` too (#42).
3. **Lock updates only from Renovate or Dependabot.** Considered in #37. Why it was not chosen is not recorded.

## Decision

- The lock is only ever updated starting from the existing one (ff79df0, `CLAUDE.md` "Gotchas"; `CLAUDE.md` "Must
  never happen").
- `.github/workflows/lock-drift.yml` runs `scripts/lock-drift.mjs` on PRs that touch `package-lock.json`. It fails when
  more than 60 entries move against the base, or when `lockfileVersion` changes. A deliberate large move is labelled
  `deps:lock` (#42). `make lock-check` runs it locally (#42).

## Consequences

- Good: a real bump moves far fewer entries than a fresh resolve (the maplibre 5 → 6 upgrade moved 15; the seed commit
  538), so the threshold separates them (#42).
- Bad: a large but legitimate update needs the label (#42).

## When to revisit

Not recorded.

## Sources

- Commit ff79df0, `CLAUDE.md` "Gotchas" (the arborist crash and the seeded lock).
- smk762/argus-sightline#37 (the gap and the candidate checks), #42 (`lock-drift`).
- `CLAUDE.md` "Must never happen".
