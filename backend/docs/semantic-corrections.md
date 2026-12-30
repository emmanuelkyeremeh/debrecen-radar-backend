# Clock corrections and line-edit semantics

The preserved `audit-matrix-final-20261227` baseline finished at 121/123 turns and 70/72 conversations. The two remaining errors were valid-looking but semantically incorrect patches, not provider failures.

## Changes

- Clock values and clock purpose are independent. The checklist now supports a neutral `time` rule. A clock-only edit inherits the previous `arriveBy` relation; explicitly sourced arrival/departure wording can replace it even if the model chooses the wrong clock field. Explicit resets/clears do not silently inherit an old deadline. Conflicting generated clock values are rejected rather than hidden by normalization.
- Source-backed line withdrawal compiles to removing a requirement, not adding an exclusion. Permission compiles to allowing a line, not making it preferred or mandatory. Positive exclusion wording remains an exclusion. Multiple removals compose before replacement so one removal cannot restore another.
- A new ban supersedes an older line requirement across singular/plural legacy fields. A requirement explicitly restated alongside a ban remains a contradiction and is clarified.
- An explicit departure change clears an inherited `latestDeparture` arrive-by ranking goal so it cannot silently restore arrival mode.

The guards operate on validated, quoted rules and existing conversation state. They introduce no place aliases, coordinates, provider changes or unbounded model retries. Existing factual resolution, source checks and rate-limit handling remain active.

## Verification

`test/edit-semantics.test.js` covers inherited arrival/departure modes, wrong generated clock fields, explicit purpose switches, new-trip resets, contradictory clocks, constraint-preservation wording, withdrawals, permissions, actual bans, unbanning, duplicate removals, singular/plural state and explicit conflicts.

Original live failures are rerun in `data/private/robustness/semantic-corrections-originals.{json,md}`. The two original conversations passed all four turns, with seven successful NVIDIA calls and no 429 responses. That run exercises the initial core fix; later hardening is covered by local regressions and subsequent versioned validation.

The independent fixture `test/fixtures/correction-counterexamples.json` verifies explicit departure and genuine exclusion requests rather than weakening them to make the failing prompts pass. Its live report is `data/private/robustness/semantic-corrections-counterexamples.{json,md}`. Runs use the existing 45-second provider-call gap and 60-second user-turn gap, with no overlapping live processes.

```sh
npm test
npm run eval:robustness -- --live --case=missing-origin-with-edits,withdraw-not-ban --run=corrections-originals-new
npm run eval:robustness -- --live --fixtures=test/fixtures/correction-counterexamples.json --run=corrections-counterexamples-new
```

`--fixtures` accepts a local JSON fixture array and validates it using the same oracle. Omitting it uses the unchanged 72-conversation catalogue. Separate fixtures keep the historical baseline and family split intact. Preserve every run's code/feed/model fingerprint, and do not count pending or unrun cases as passes.

## Results

- Original failed conversations: 2/2 conversations, 4/4 turns passed; seven successful provider calls.
- Explicit-departure and genuine-ban counterexamples: 2/2 conversations, 4/4 turns passed; seven successful provider calls.
- Combined targeted live coverage: 8/8 turns, 14 HTTP 200 responses, no rate limits.
- Final local regression suite: 318 backend + 36 frontend + 40 integration = **394 passing tests**.

The live runs cover the core semantic changes at their recorded code snapshots. Subsequent state-alias/goal hardening has dedicated regressions; the fresh `semantic-corrections-matrix-final` run checks the final implementation fingerprint across all 72 conversations / 123 turns. Do not equate the targeted eight-turn score with a completed full-suite recheck.
