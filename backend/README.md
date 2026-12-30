# Debrecen Radar backend

The active chat architecture is a conversational agent: **user message → model → factual tools → results back to the same model → answer and map**. The language model chooses tools and explains results; the timetable router computes feasible journeys. The superseded JSON interpreter and its old evaluation commands are historical and are not the current chat quality test suite.

## Run and configure

Run `npm run dev` from the repository root to start the backend and frontend. Secrets belong only in the backend environment, never client code or test reports. The current agent adapter uses:

```
AI_PROVIDER=nvidia
AI_ARCHITECTURE=agent
NVIDIA_MODEL=nvidia/nemotron-3.5-super-vl-120b-a12b
NVIDIA_REQUESTS_PER_MINUTE=32
```

Set `NVIDIA_API_KEY` privately. The shared account gate counts every model/tool follow-up request, not just user messages, and stays below the requested 40-RPM ceiling. Requests are queued; provider failures do not silently switch models or retry. A timed-out turn does not commit its partial edits. Free-endpoint availability and trial terms are provider-dependent; this configuration is not a production availability guarantee.

## Current evaluation

From `backend`:

```
npm test
npm run test:human50
npm run eval:agent
npm run eval:agent -- --live --batch=1 --run=my-run
npm run eval:agent:report -- data/private/human50/my-run
```

`eval:agent` without `--live` validates the frozen **50-conversation / 104-user-turn** catalogue without model requests. Batches 1–10 run five original conversations sequentially. There is one live-run lock, a shared provider rate gate and a gap between user turns. An API error stops execution for inspection. `--case=<IDs> --rerun` creates separate fresh attempts; it does not overwrite failed evidence.

The tests cover ambiguous places, missing information, schedule edits, hard constraints versus preferences, consent, round trips, time-bounded tours, independent journeys, language/noise, and factual grounding. State assertions and transcript review are separate. A fluent response or a passing local unit test is not a live reliability score. Read [the research, protocol and limitations](docs/human50-evaluation.md).

Evidence defaults to `data/private/human50/<run>/`. `.sessions.json` contains signed credentials and must remain private. Export only explicitly selected public attempt records and reviews, never the entire private data directory.

## Important behavior

- Place tools distinguish venue coordinates from transit stops. Stop-level matches disclose entrance precision limits.
- Unconfirmed times cannot silently use the UI's default clock. Arrival-only deadlines use reverse timetable search.
- Explicit requirements remain separate from soft rankings and server search defaults. Preview changes need a later user acceptance.
- Saved journeys have independent state. Another journey can be remembered without changing the selected map.
- Route-card selection validates ownership and freshness and uses zero model calls. A paired return is recomputed from the selected outbound arrival and stay. Open tours keep each option's destination and waypoint order.
- Tour end times govern their search budget. Corridors and coverage limits are rendered from factual results; extra sightseeing stops require replanning.
- Reply-language changes apply to both conversational prose and generated route facts.
- Public progress reports model/tool stages. Provider private reasoning is discarded, not displayed or logged.

Timetable coverage and realtime freshness come from loaded data. A partial search does not prove impossibility or optimality; scheduled services are not a guarantee of future operation. Walking links are approximate, not verified accessible paths. Model-request latency can still dominate multi-tool turns.

[Historical interpreter and evaluation notes](docs/legacy-interpreter-notes.md) are retained for audit only. [Agent implementation notes](docs/conversation-agent.md) describe the native loop.
