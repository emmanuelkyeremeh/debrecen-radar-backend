# Human50: conversational failure evaluation

This replaces the previous small conversational evaluations. Historical results remain available, but are not current-suite passes. Router/data integrity tests and native-tool contract tests remain separate functional checks.

## Research and design

[CheckList (Ribeiro et al., ACL 2020)](https://aclanthology.org/2020.acl-main.442/) motivates capability coverage, minimum-functionality checks, meaning-preserving variants and directional edits. [tau-bench (Yao et al., 2024)](https://arxiv.org/abs/2406.12045) motivates evaluating evolving conversations against actual tool/state outcomes, and warns that a single success does not establish repeatability. We do not claim a pass-k reliability score from this exploratory run. [InfoQuest (Oliveira et al., 2025)](https://arxiv.org/abs/2502.12257) further motivates missing-information and clarification cases. [TurnFlow (Chen et al., 2026)](https://arxiv.org/abs/2611.10412) motivates checking whether revised requirements actually affect behavior, especially during goal shifts and scope changes.

The suite has **50 original conversations, 104 user turns, 10 families**: place identity, missing information, temporal state, hard requirements, preferences/consent, round trips, time-bounded tours, independent trip scope, language/noise, and factual grounding/coverage. Each conversation has a human goal and explicit state/tool expectations, including follow-up corrections, cancellations and reversals. These are multi-turn interactions, not 50 isolated prompts. No user-simulator or judge LLM consumes extra requests. One manual-map-pin fixture is marked explicitly; it is not inferred GPS.

A successful-looking paragraph cannot override incorrect endpoints, missing constraints, an invented route, or a stale map selection. Assertions check factual endpoint identity/branch, temporal fields, consent-preserved caps, actual route modes/lines, visit count, round-trip state, tour bounds, selected-map metrics, and required factual tool use. An empty failure list means those assertions passed—not that every prose claim is correct. The coding assistant separately reviews transcripts for usefulness, unnecessary clarification, factual explanations, actual completion and latency. These are assistant-reviewed synthetic conversations, not independently human-annotated field data.

The suite is written before execution and fingerprinted in the run manifest. It is exploratory, not independently collected blind data. Fixes are general tool/data/state corrections; a rerun of an exposed case is a regression check, not a holdout score. Future unseen families are still needed.

## Running and pacing

From `backend`:

```
npm run eval:agent
npm run test:human50
npm run eval:agent -- --live --batch=1 --run=human50-v1
```

The default command only validates and lists coverage; `--live` executes against the actual running `/api/chat` service. Batches 1–10 contain five conversations each. A new conversation ID isolates each case. Each batch uses one distinct simulated test user, preserving its signed session privately; within-batch message counts stay below the ordinary 100-message user quota. All model calls still use the **same provider account and shared 32-RPM gate**, including native-tool follow-ups. No key rotation, fallback provider, concurrent live runs or automatic provider retries occur. A 3-second gap separates completed user turns. A provider/API error stops the batch for inspection.

`--case=01-vague-bar,02-main-station` selects specific IDs. Existing attempts are skipped. `--rerun` creates a new attempt and fresh conversation; it never replaces the failed first-run evidence. Public attempt JSON stores responses, public native tool messages, factual state/route summaries, timing, oracle failures and code revision. Later runner versions also fingerprint the oracle; earlier attempts remain unchanged. Oracle improvements are reported separately and never retroactively overwrite first-run outcomes. Signed session tokens are kept only in a private `.sessions.json`, never public reports.

Run output defaults to `backend/data/private/human50/<run>/`; `EVAL_DIRECTORY` overrides the run root. A global live lock prevents overlapping suite runs. After interruption, inspect its recorded PID rather than deleting an active lock.

## Fix-and-verify protocol

1. Run five conversations sequentially and inspect all answers, tool errors and state assertions.
2. Separate application defects, provider failures and mistaken evaluation expectations; preserve each original result.
3. Fix a general cause, add an appropriate local contract check, and rerun the exposed conversation as a new attempt.
4. Continue with the next batch; record the implementation revision per attempt.
5. Report unique conversations executed, original failures, retest outcomes, unresolved problems and latency separately. Do not label local tests or fluent prose as additional live successes.

The runner exercises API/tool state and map selection metadata. It does not claim that all 50 conversations were driven visually in a browser; browser replay checks remain separate evidence.

## Tool-boundary verification

The exposed unknown/out-of-city case showed that prompt guidance alone could still substitute a local endpoint. The implementation now tracks failed place-identity lookups within a turn and rejects endpoint changes and route computations while they remain unresolved. A factual matching refinement can clear that debt; unrelated local candidates cannot. Native contract tests force the attempted substitution, reuse of old endpoints, valid typo recovery and accepted next-turn local leg. The fresh live retest separately verifies the intended conversation. This does not claim that code can determine every cross-turn semantic acceptance; faithful interpretation still depends on the model.

Nearby same-name results are distinguished from distant branches using factual spatial context. A canonical area anchor may serve a broad area-based starting point; an exact building or branch remains a separate identity. Tour objectives and generated coverage labels are checked separately from timing feasibility.
