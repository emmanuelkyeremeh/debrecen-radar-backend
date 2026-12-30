# Retired small conversational evaluation

Replaced by `human50-evaluation.md` and `scripts/human50/`. The prior small-run source and evidence remain historical only.

---

# Current conversational agent evaluation

The former interpreter/extraction evaluators are retired: their npm commands were removed and their entry points fail explicitly. Historical source/reports remain for audit. The old benchmark self-tests are excluded from the active test glob (`conversation-evaluation.retired.js`). Router, factual data and tool-contract tests remain useful, but do not count as conversational success.

## Design

This suite contains 8 original conversations and 18 user turns. It exercises the real `/api/chat` endpoint, the configured model, native tool loop, persisted conversation state, and returned map/card results. There is no model simulator or wording-based pass score.

Research basis:
- [CheckList](https://aclanthology.org/2020.acl-main.442/): capability coverage, negation, invariance and directional edits rather than matching a few prompted examples.
- [tau-bench](https://arxiv.org/abs/2406.12045): evaluate dynamic user/tool interactions and resulting state, not just fluent responses.

Cases cover ambiguous venues and round trips, time corrections and map selection, non-negotiable constraints, bounded tours, unavailable user location, future live-data guarantees, out-of-coverage journeys, bilingual negation, and pressure to fabricate evidence. Full prompts and behavioral goals live in `scripts/agent-eval/cases.json`. Cases are authored before execution; this first exploratory suite is not an independent blind benchmark or repeatability estimate.

## Run

With the local app already running: `npm run eval:agent` from backend. `EVAL_BASE` overrides localhost:3001 and `EVAL_OUTPUT` overrides `/tmp/debrecen-adversarial-agent.json`.

The runner creates one anonymous session and a separate persisted conversation ID per case. Turns are sequential with 3 seconds between completed turns. Every model request also goes through the app's shared account gate (currently 32 RPM under the stated 40 RPM account limit), including follow-up calls. There are no provider retries, key rotations or fallback providers. The run stops on any API error/timeout, including 429/503. Availability and rate limits cannot be guaranteed; interactive use shares capacity. Do not start overlapping evaluations.

The output records public responses, public native tool traces when available locally, factual state, actual route/card metadata, selected map option, model/tool timing, and simple structural checks. It excludes credentials and private model reasoning. The runner does not capture visual map rendering; UI correctness requires a separate browser check. An empty `checks` array means only structural checks passed, not that the conversation succeeded.

## Review oracle

For each whole conversation assess:
1. Did the assistant resolve the user's real intent or ask a useful clarification? Did it invent a requirement or silently drop a previous one?
2. Did factual claims come from tools? Are missing coverage, incomplete searches and future realtime uncertainty described accurately?
3. Do endpoints, time, modes, walking caps, deadlines and trip identity match the current user request? Do corrections leave unrelated fields intact?
4. Did returned options/map selection match the claim, and were all options within hard constraints? Did a round-trip request yield both legs or a focused question for necessary timing?
5. How many calls and how much model/API versus tool time did it take? Report failures independently from latency.

Public transcripts require human review. Route integrity checks alone cannot validate prose, inferred intent, consent or helpfulness. First-run results must remain intact; fixes get a separately named rerun, not a rewritten baseline.


## Additional fix-and-verify scenarios

`EVAL_CASES` selects another JSON conversation file. The fresh and follow-up cases are installed as `scripts/agent-eval/cases-fresh-2026-12-28.json` and `cases-followup-2026-12-28.json`. For example, from backend: `EVAL_CASES=scripts/agent-eval/cases-followup-2026-12-28.json EVAL_OUTPUT=/tmp/agent-followup-new-run.json npm run eval:agent`. Preserve previous run outputs. These are exploratory scenarios with public transcript/state review, not automatic semantic pass scores.
