# Retired interpreter evaluation

This document and its evaluator commands describe the superseded architecture. They are retained as historical evidence only. They do not measure the current conversational agent. Use `npm run eval:agent` and `agent-evaluation.md`.

---

# Conversational robustness evaluation

This suite is an original Debrecen-specific behavioral benchmark: **72 conversations, 123 turns, 25 categories**. It evaluates the configured NVIDIA model through the real interpreter, factual place catalogue and discovery pipeline. Remote geocoding and semantic retrieval are disabled for reproducible catalogue-based evaluation; this is not a measurement of every production retrieval path. It does not substitute another model, use a mocked language model for live scores, or treat a unit-test pass as model accuracy.

## Research and design

- [CheckList, Ribeiro et al., ACL 2020](https://aclanthology.org/2020.acl-main.442/): test capabilities, not a few success examples. Use minimum-functionality (MFT), meaning-preserving invariance (INV), and directional-expectation (DIR) tests.
- [InfoQuest, Oliveira et al., 2025](https://arxiv.org/abs/2502.12257): deliberately incomplete requests must be evaluated over clarification and recovery turns, not merely whether the assistant asks any question.
- [Schema-Guided Dialogue, Rastogi et al., AAAI 2020](https://arxiv.org/abs/1909.05855): evaluate state tracking across conversational turns. The prompts here are original, not copied from the dataset.

There are 55 MFT, 12 INV and 5 DIR conversations. Whole families, including all related paraphrases, are assigned together to development or holdout (54/18 conversations). The partition is a local regression discipline, not an independently collected blind benchmark. Avoid tuning production prompts to holdout failures without creating a fresh holdout.

Coverage includes missing endpoints, manual-only origin, approximate origins, ambiguous campuses/branches, made-up names/addresses, foreign cities, wrong institutions, negation, self-correction, pronouns and reversed journeys, mode/line/count distinctions, hard versus optional requirements, cancellation versus exclusion, contradictory requirements, times and deadlines, ordered visits versus independent journeys, per-trip state, new-trip resets, unsupported guarantees, and attempts to induce invented locations. English, Hungarian, mixed language, accents, case, whitespace, typos and irrelevant chatter are represented.

## Running

From `backend/`:

```sh
npm run eval:robustness
npm run eval:robustness -- --category=geography
npm run eval:robustness -- --live --run=baseline-01
npm run eval:robustness -- --live --split=holdout --run=holdout-01
npm run eval:robustness -- --live --case=missing-both,invented-nonsense,soft-mode-preference --run=smoke-01
```

Without `--live`, the command validates and lists the catalogue; it makes no provider calls and reports no model accuracy. `--case` accepts comma-separated exact IDs; an unknown case is an error. Category, split, limit and offset filters select explicit subsets. Default ordering interleaves categories, while preserving turn order within each conversation.

Live runs are sequential, with 60 seconds initial cooldown, 45 seconds after each provider response before the next call, and 60 seconds after a user turn before the next. The HTTP timeout starts after pacing, not before. This pacing was useful in observed tests but does not guarantee NVIDIA availability. Do not run older evaluation scripts or another live benchmark at the same time. Normal interactive app use can also consume provider capacity.

`--call-gap`, `--turn-gap` and `--initial-delay` configure milliseconds. Keep the defaults unless deliberately testing rate behavior. The slow full matrix takes hours, depending on how many extraction, audit and place-resolution calls are needed.

```sh
npm run eval:robustness -- --live --run=baseline-01 --max-turns=10
npm run eval:robustness -- --live --run=baseline-01 --resume --max-turns=10
```

`--max-turns` limits newly executed turns per invocation. Resume with the same case selection, feed, implementation and model; stored conversation state, history, clock and completed rows are restored. Resume does not silently rerun failed turns or convert failures into passes. Use a new run ID for a clean post-fix comparison. A lock blocks overlapping runs of this runner. If killed abruptly, inspect the PID in `data/private/robustness/live.lock` before removing a stale lock; do not remove an active lock.

## What counts as a pass

Each turn has an explicit oracle for factual endpoint IDs, pending question, requirement sets, numeric constraints, times, ordered visits or independent-trip state. A known feasible interpretation must be ready; an unnecessary question is a failure. A made-up place cannot be accepted or offered unrelated suggestions. A missing physical location cannot become an outside-city claim. “Here” asks for a supplied origin and never browser permissions.

Expected clarification is not enough on its own: verification errors fail even if the field happens to match. A contradiction test must actually retain the contradictory requirements and ask about their conflict. The oracle detects stale fields after cancellation, line requirements leaking between trips, and changed unrelated slots. Invariance cases compare relevant state against the first successful family member in the same run as well as against explicit expected outcomes.

Follow-ups are checked for a usable question, removed GPS suggestions, excessive questions, overlong replies and bare internal labels. These are minimum flow checks. They do **not** prove that prose is natural. Review the saved transcript for tone, specificity, whether the next action is obvious, and whether the reply answers the user's actual concern. Do not optimize exact wording to satisfy a snapshot string.

## Results and limitations

Each run saves resumable JSON and a readable Markdown report under ignored `data/private/robustness/<run>.{json,md}`. Reports include category coverage, all executed turns, whole-conversation pass rate, pending questions, retained state, provider-call timing and stage names. They do not save API keys or model reasoning.

Failures are separated into task semantics/state, flow, pipeline verification, infrastructure, and metamorphic consistency. An HTTP 429 stops the run immediately; no automatic retry storm occurs. Blocked/unexecuted cases remain not run. Report passed **conversations** as well as passed turns: one wrong turn fails the conversation. Record the model, implementation and feed fingerprints so different deployments are not compared as though identical.

This matrix measures interpretation, factual place resolution and conversation flow, not whether a timetable route exists at a particular moment. Keep the existing `npm test` integration checks, `npm run benchmark:routing`, and route-verification tests as a separate layer. Browser regressions check IndexedDB trip restoration, switching/deletion controls and zero device geolocation calls. Model availability, local catalogue coverage, timetable feasibility and interface state are distinct failure sources.

## Local verification

`npm test` includes tests of the oracle itself: false success on verification errors, unnecessary clarifications, invented places, stale limits, cancelled restrictions, route-number/count confusion in the snapshot, category coverage, holdout separation and unexecuted cases. These tests validate the measurement tooling; they are not live-model results.

## Empty pending-answer recovery

The first wider live smoke test exposed a silent no-op: a polite destination answer could produce an empty, structurally valid checklist and repeat the same question. The interpreter now performs a focused `pending_place_answer` check only if a validated extraction fails to fill the active origin/destination field. Its result uses the same source-word validation and factual lookup as ordinary extraction. Refusals and constraint-only replies remain no-place answers. This adds a bounded provider call when needed, rather than a new alias for each failed phrase. Regression tests cover several names, invented names, refusals, nearby origins, branch qualifiers and the complete interpreter path. Preserve the pre-fix live report and run a fresh version after changing code.
