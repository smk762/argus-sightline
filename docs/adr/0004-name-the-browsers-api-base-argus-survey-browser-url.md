---
status: proposed
date: 2026-11-24
deciders: [smk762]
supersedes: []
superseded-by: []
tags: [config, suite, breaking]
---

# 0004. Name the browser's API base `ARGUS_SURVEY_BROWSER_URL`, not the suite-wide `ARGUS_SURVEY_URL`

## Context and problem

Sightline read `ARGUS_SURVEY_URL` as the API address the browser uses (#1, "Plumbing"). argus-cortex 0.16 made that
name the suite-wide address servers use to reach argus-survey, read from the environment and the suite file (#53;
smk762/argus-cortex#209). A host that set the suite-wide value (`http://survey:8107`) would have handed the browser a
URL it can't reach (#53).

## Decision drivers

- One name must mean one thing across the suite (smk762/argus-cortex#209).
- The browser needs an address it can reach, which a server's peer URL often is not (#53;
  [ADR-0002](0002-the-browser-calls-the-survey-api-directly.md)).

## Considered options

1. **Rename the browser's variable to `ARGUS_SURVEY_BROWSER_URL`.** Chosen (#53).
2. **Drop the variable.** Rejected: compose sets it from `SURVEY_PORT`, and a LAN or proxy deployment overrides it
   (#53, "Dropped").

## Decision

- `ARGUS_SURVEY_BROWSER_URL` is the API as the browser sees it. It is set in `src/lib/runtimeConfig.ts`,
  `compose.yaml`, `.env.example` and the README (#53). Compose deliberately does not pass `ARGUS_SURVEY_URL` to the UI
  (`compose.yaml`, ui service).
- For migration, the old name is read only when the new one is unset and the value is a path (exactly one leading `/`),
  with a deprecation warning. Any other value under the old name is ignored, with a warning that names the variable and
  never the value (#53, "The old name"; #61).
- `make demo-record` and `make tape` call the API from Node, which is the suite-wide meaning, so they keep reading
  `ARGUS_SURVEY_URL` (#53, "Kept").

## Consequences

- Good: setting the suite-wide peer URL on a host no longer breaks the UI (#53).
- Bad: a breaking rename for anyone who set the old name for this UI. argus-studio's compose needed the same rename
  (#53, "Migration").
- Bad: an empty `ARGUS_SURVEY_URL` no longer means same origin. `ARGUS_SURVEY_BROWSER_URL=` does (#53).

## When to revisit

Not recorded.

## Sources

- smk762/argus-sightline#53 (the rename, what was kept, and the migration rules).
- smk762/argus-cortex#209 (suite-wide peer URLs).
- smk762/argus-sightline#61 (the warning names the variable, never the value).
- `compose.yaml`, ui service comment.
