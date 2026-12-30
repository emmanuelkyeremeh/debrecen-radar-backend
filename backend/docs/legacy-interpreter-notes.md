# Historical interpreter notes — retired

These notes describe the superseded interpreter and old evaluations. Use backend/README.md and docs/human50-evaluation.md for the active conversational agent and tests.

# Debrecen Radar backend

Self-contained Express API. No frontend or sibling shared folder is required. Node 22+.

```sh
npm ci
cp .env.example .env
npm run feed:refresh
npm test
npm start
```

Use `npm run dev` for local watch mode. Keep `.env` local/ignored; put `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_WORKERS_AI_TOKEN` here (or set server-host environment secrets). No database is required. `HOST=0.0.0.0` is normally needed on hosted containers; set `PORT` as required by the host. Configure `FRONTEND_ORIGINS` as a comma-separated allowlist of exact frontend origins. `/health` is the readiness endpoint. This API does not serve frontend files.

Timetable data goes in `data/feed.json` via `feed:refresh`. Without it the API uses a clearly labelled synthetic demo. Fetch a current timetable during deployment/build or provide the generated file as a deployment artifact. `geometry/osm-routes.json` is bundled; missing/unmatched geometry falls back to labelled approximate lines. Check feed dates and public reuse permission before public deployment.

AI is an optional intent parser. It resolves real stops/Photon places, infers a grounded editable place and asks a focused follow-up when a place cannot be resolved, validates supported settings, and leaves feasible trip computation to the timetable router. It does not invent routes, coordinates or arrival times. Bounded longer-ride tours, mode requirements/counts, avoided/preferred lines and modes, arrive-by/latest departure, transfer buffers, waiting limits and up to three ordered visits are supported. Accessibility, seats, fares and non-DKV transport are not inferred.

Default model: `@cf/google/gemma-4-26b-a4b-it`. At most one bounded nonstreaming REST request per new description, temperature 0, full supported JSON schema with explicit nulls for unspecified fields, reasoning disabled, 1200 completion-token ceiling, 25-second timeout. Strict application validation accepts both documented REST response and observed chat-completion envelopes. No automatic provider/model fallback. UI/live updates do not call AI. Exact simple edits bypass the model. Identical concurrent prompts share one provider call; validated intent is cached. Typed ride comparisons and arrival/departure clocks are compiled into routing constraints. Broad semantic keyword overrides are not applied after the model. Context-sensitive caching includes the current validated trip and pending question. Descriptions up to 6000 characters are accepted without silently truncating them. Provider errors leave manual planning available.

`AI_DAILY_REQUEST_LIMIT=100` caps provider calls per UTC day per running process (max configured cap 250); validated intents are cached in memory. Restarting or scaling processes resets/multiplies this local cap. It is not a billing limit. Keep the Cloudflare account on Workers Free to have Cloudflare reject requests beyond its daily free allocation. No plan upgrades or paid services are configured by this application. CORS is not authentication; add deployment rate limiting before a broad public launch.

Sources checked 2026-12-24:
- https://developers.cloudflare.com/workers-ai/models/gemma-4-26b-a4b-it/
- https://developers.cloudflare.com/workers-ai/get-started/rest-api/
- https://developers.cloudflare.com/workers-ai/platform/pricing/

Gemma is the current default. Model smoke tests and route regression checks are separate: neither structured JSON nor a small passing test set establishes perfect language understanding. Re-evaluate against fresh English/Hungarian requests before public launch.


## Advanced routing and service evidence

The route search tracks modes, per-mode boarding caps, required transport and ordered waypoint progress before pruning. Tours maximise riding time (not waiting), use a 10–240 minute whole-journey budget or compare bounded budgets when no duration was stated, avoid reboarding a previously used line and return the best journeys found. Searches are bounded to six rides, 96 retained labels per stop and 128 onboard candidates; a time guard returns feasible results found so far and reports when the guard fires. This is not a globally optimal longest-path guarantee. Ordinary 0–10 extra-minute controls remain supported. Public concurrency capacity still needs load testing.

Visits can be timetable stops or geocoded places. Nearby place visits use labelled approximate walking detours out and back from a stop (within 250 metres straight-line), with dwell time and walking included in the budget. A zero-minute stop visit can be passed through on a vehicle. Full pedestrian path correctness is not claimed.

Arrive-by searches consider departures up to the chosen journey budget before the deadline including the preceding service day when the window crosses midnight; latest-departure is the default goal for AI arrival deadlines. Ordered visits support up to three places and 0–120 minutes each. Requirements and computed vehicle counts are editable/visible.

After an explicit unsuccessful search, `/api/service-options` checks a later window today and representative published service days up to seven days before/after, within loaded feed coverage. It preserves the same requirements and returns actual computed alternatives. This additional bounded check reports partial searches. A past published schedule is NOT an observed operation or prediction of future resumption. There is no historical live archive; nothing is extrapolated outside the feed's service dates. Suggestions can be selected to run that dated journey search.

Researched against GTFS calendar/exception rules and Cloudflare's JSON schema format:
- https://gtfs.org/documentation/schedule/reference/
- https://developers.cloudflare.com/workers-ai/features/json-mode/

## Inference-first planning flow

Ambiguous geocoder candidates are ranked using the entered name/address and DKV stop matches, including Hungarian út/utca variants. A clear grounded match is filled into editable controls. Close matches receive bounded semantic resolution, and genuinely ambiguous branches ask one concise follow-up. If no reliable match exists the field remains unresolved; no coordinates are invented.

Tours without an explicit duration compare bounded 45-, 90- and 120-minute searches, returning distinct feasible options with each budget displayed. The manual time limit disables automatic comparison when edited. AI interpretation and manual routing remain separate.

## Correctness and ordinary-search update

Exact/minimum ride requirements are symmetric for buses, trams and trolleybuses. A direct singular-vehicle request is interpreted as one boarding of that mode. Required counts are applied inside routing; other modes are not offered as substitutes. Mode labels come from GTFS, not AI (for example 22 and 30 are buses; 5 is a trolleybus).

Ordinary earliest-arrival searches group candidates by relevant constraint state rather than full route history. Expensive intermediate call arrays are materialized only for returned journeys. Default searches no longer impose an unrequested relaxed-baseline extra-time filter; the comparison applies only when explicitly selected. This removes a false no-result for Campus Hotel → Júlia-telep with a valid later line 23 departure.

The language model remains an interpreter, not an authority on route feasibility. Parser/engine regression tests are not a benchmark proving general model understanding. Broader natural-language accuracy evaluation is still needed before claiming production reliability.


## Trip conversation API

`POST /api/interpret` accepts `{text, context?}`. The response includes a compact `conversation` object; send it back as `context` with the next reply. It contains validated intent plus the pending question, not a session ID or database record. Context is bounded to 8000 serialized characters; text remains bounded to 6000 characters. Treat it as user-supplied and validate again on every turn. Do not put credentials in the client.

`clarification` contains a field and English/Hungarian question. `ready` is false until required places and deadlines are resolved and requirements are consistent. `changedFields` and `replaceSettings` let the frontend apply a complete constraint state without reverting a manually chosen endpoint unnecessarily. `clearFields`/`resetTrip` are validated intent operations. Numbered rides use a generated comparison object, compiled to the router's min/max counts; arrival/departure clocks are likewise compiled. Exact known-place answers can avoid a provider call.

Ordered visits are one list, and returned journeys undergo an independent itinerary compliance check before publication. This does not establish exhaustive search or global optimality.

## Grounded multilingual place resolution

The bundled `data/places/debrecen.json` is the primary city place source, alongside DKV stops. It is independently deployable with this backend and needs no hosted database or embeddings. See `data/places/README.md` for ODbL attribution, coverage, timestamps and refresh instructions. The catalogue includes alternate names, factual OSM IDs, addresses and facility categories. Matching supports English/Hungarian place types, accents, limited spelling errors and Hungarian suffixes; source evidence stays separate from search normalization.

A clear local match needs no additional AI call. Uncertain matches are supplied to Gemma as a bounded list of factual candidate IDs. The model may select a supplied ID, report ambiguity or propose a limited revised query. The server validates IDs and named branch/campus qualifiers; coordinates always come from source records. One turn is capped at two model calls total, including malformed-extraction/source-evidence repair and candidate resolution. Both calls share the existing provider budget. Results of failed verification never silently relax trip requirements. Genuine ambiguity asks a short question containing candidate names; retrieval outages and missing records have distinct messages.

Provider output uses a strict JSON schema with explicit field definitions in the model context. A live evaluation showed that removing those definitions weakened extraction, so that proposed token optimization was rejected. Local lookups and itinerary postcondition checks consume no model tokens. The verified branch's original street-qualified query survives subsequent replies and manual edits. No new per-user prompt cap, paid model, account, database or billing change is introduced.

`PLACE_REMOTE_FALLBACK=false` disables remote search entirely. With fallback enabled, uncovered local queries can use `PHOTON_URL`, with bounded concurrency, coalescing and positive/short-lived negative caches. The public Photon demo is suitable for occasional fallback only; at larger scale disable it or configure an appropriate endpoint. Overpass is never called at runtime.

High-risk structured states receive a focused semantic review within the same two-call ceiling: unsupported guarantees, invented/missing deadlines, compound ride requirements, hard zero-transfer limits, and proposed intermediate visits. Each visit requires an explicit requested/not-requested decision backed by source words, so a rejected branch cannot be silently retained as a waypoint. Unavailable or invalid required review produces a visible requirements question instead of publishing an unchecked itinerary. Exact validated local commands still bypass the model. Provider requests share two concurrent slots and a small bounded queue; short bursts no longer immediately reject a third user.


## Resource monitoring

Operational metrics use Node built-ins, no paid analytics service. The local backend `.env` has a generated `METRICS_TOKEN`; add that environment variable separately on your deployed backend to enable its admin endpoint. Do not copy it into frontend configuration. A token of at least 24 characters enables `GET /internal/resources` with `Authorization: Bearer <token>`; missing/short tokens disable the endpoint. Metrics are never public or part of `/health`.

- `npm run metrics`: watch the local backend every 10 seconds. Use `npm run metrics -- --once` for one reading, or pass an HTTPS backend base URL to inspect a deployment with its matching token.
- `npm run profile:resources`: start an isolated real-timetable backend, perform six representative route searches and print memory/CPU timings. Stops the test process afterward; makes no AI/live-feed calls. Local machine results are not cloud capacity estimates.
- Structured `backend_resources` log entries are emitted every 60 seconds. Set `METRICS_LOG_INTERVAL_SECONDS=0` to disable these log entries. Provider-specific usage and request/operation counters are included.

Measures RSS, heap/external memory, Node lifetime peak RSS, CPU time, event-loop lag/utilization, GC time, active requests, endpoint latency/error histograms, synchronous route/service-search CPU and provider token usage. CPU 100% is one core. Async request latency includes waiting, so it is not mislabelled as per-request CPU. Provider fetch timing stops at response headers; `/api/interpret` timing includes the complete pipeline. Peaks/history and counters reset on restart; each replica has its own metrics. History and metric cardinality are bounded. Prompts, locations, IPs, query strings and credentials are excluded.

## NVIDIA evaluation client

`server/nvidia-client.js` uses the official hosted `/v1/chat/completions` endpoint, server-only `NVIDIA_API_KEY`, bounded output/timeouts, JSON output modes and fail-closed handling. No automatic retries or provider changes. `npm run benchmark:nvidia` runs a small independent synthetic extraction exercise, not the application's internal prompt or schema, and does not establish end-to-end accuracy. It stops a model on rate limits/timeouts. Select the text-generation provider explicitly with `AI_PROVIDER=nvidia` or `AI_PROVIDER=cloudflare`. NVIDIA free API endpoints are for prototyping/evaluation under their trial terms; do not assume public production entitlement.


## NVIDIA trip-planning integration

Set `AI_PROVIDER=nvidia`, `NVIDIA_API_KEY` and optionally `NVIDIA_MODEL=nvidia/nemotron-3.5-super-vl-120b-a12b` in the backend environment. Cloudflare remains supported via `AI_PROVIDER=cloudflare`; missing NVIDIA credentials do not silently fall back to another provider. Restart the backend after environment changes. `/api/network` exposes `aiProvider`, `aiModel` and `aiAvailable` without credentials.

The same checklist, transport verification, conversation, place-resolution, validation, caching and bounded work queue use the selected provider. NVIDIA calls use strict JSON schema, non-streaming completions, thinking disabled and a 25-second provider timeout. Existing daily/turn limits apply. Token usage and provider request latency feed the resource monitor. Separate semantic place embeddings retain their existing Cloudflare configuration and local-search fallback. This provider switch is intended for local development/testing under NVIDIA's API trial terms.

### Chat history and NVIDIA allowance
The frontend saves conversations and compact route summaries in IndexedDB on the visitor's device. Restored results are historical; “Plan again now” performs a fresh timetable search. The backend does not store transcripts or use IP addresses to retrieve chats.

NVIDIA requests require an anonymous signed session from `POST /api/session`. Each browser receives 100 successful AI-assisted messages per UTC day; internal model calls share one message reservation. Failed requests and turns resolved without NVIDIA calls are refunded. Manual planning remains available. Cloudflare retains its separate configured daily model-call cap. NVIDIA model starts are spaced at 32 calls/minute per backend process.

Usage counters and the signing secret live in `data/private/` (excluded from Git), or `NVIDIA_QUOTA_DIRECTORY`. Mount a **durable volume** there in deployment so restarts and redeploys preserve allowances. This file-backed implementation supports **one backend process**. Use a shared transactional database/queue before running multiple replicas. Anonymous limits are per browser, not verified people; clearing browser storage creates a new identity.

### Language contract and live evaluation
The generated checklist uses singular origin/destination fields, ordered intermediate visits with explicit append/remove/replace operations, and typed requirement operations. Transport checks and whole-itinerary audits compose. The interpreter receives at most six recent chat messages (1,000 characters each); new and inherited place names are checked against their conversation sources before factual place resolution. A failed extraction preserves independently verifiable places and asks for clarification instead of exposing validation errors.

Run `npm run eval:language -- --live` inside the backend to run 30 semantic cases against the configured provider. Without `--live` it makes no API calls. The suite checks places, stop order, route numbers versus ride counts, negation, clocks, contradictions, cancellation and contextual edits. Results are saved under ignored `data/private/language-evaluation.json`. This checks interpretation, not the existence of timetable routes for every case. Avoid simultaneous load testing; provider capacity is shared with the app.

### Adaptive factual place lookup
NVIDIA interpretation now uses a bounded native tool loop for unresolved places. The model can search focused/translated queries, inspect factual candidates and correct recoverable tool errors. It may select only an ID actually returned for that field; coordinates remain catalogue data. Limits: three model tool rounds, six search queries, and seven total model stages per interpretation. Selected places and hard trip requirements are retained through recovery. Provider outages and unsupported identity qualifiers have different clarification outcomes.

The NVIDIA interpreter's initial search uses the local catalogue without requiring Cloudflare embeddings. Manual place search retains its configured provider fallback. Sourced organization membership enriches the catalogue's searchable metadata without changing its factual coordinates or the existing embedding corpus. Super remains the configured model; reasoning effort is explicit. `AI_PLACE_TOOLS=false` disables native place tools.

Run `npm run eval:e2e -- --live` to check resolved place IDs, deliberately unsupported places, and real timetable routes on fixed known-feasible fixtures. The result is stored in ignored `data/private/e2e-evaluation.json`. This complements the language-only suite; language parsing success alone is not end-to-end success.

### Routing progress and bounded search
The search retains verified completed journeys as soon as destination labels are found, including when a later network scan hits its time budget. Route-state keys are memoized; states requiring more mandatory boardings than remain are pruned. Completed alternatives are bounded, and the day cache shares unchanged call arrays and retains only adjacent-date services that can intersect the validated four-hour window.

`npm run benchmark:routing` replays fixed, known-feasible full-feed cases requiring tram lines 1 and 2, including the afternoon case, weekday, evening and shorter budget. Every returned option must preserve both tram modes/lines, walking and transfer limits. The benchmark uses published timetable data, not historical observed operations. A computation cutoff may still limit optimization, but it no longer discards completed feasible routes.

### Multi-turn conversational evaluation

Run `npm run eval:conversations -- --live` to test 16 original conversations (30 turns) with frozen expected place IDs, geographic scope, pending-question roles and retained line/walking/deadline constraints. It includes typos, incorrect institutions, out-of-city endpoints, branch refinements, ordinal answers, corrections and Hungarian replies. `--case="ambiguous shop"` selects one conversation. Without `--live` no API calls are made. Results are saved in ignored `data/private/conversation-evaluation.json`. Expected questions count only when appropriate; a completed follow-up must actually resolve its place. These are conversational checks, separate from the route-feasibility fixtures in `eval:e2e`.

Geographic scope is checked before local fuzzy matching. An outside-city query is retained and receives a question about the local DKV leg; it is never deliberately rewritten to a similar local stop. Unknown geography or a failed scope check cannot establish a place. Contextual place refinements may combine only source-backed prior identity and current qualifiers. Cosmetic article removal cannot activate the known-place shortcut. Browser state retains unresolved queries and partial visit sequences between turns.

Question design follows [Microsoft HAX guidance on scoping uncertainty](https://www.microsoft.com/en-us/haxtoolkit/guideline/scope-services-when-in-doubt/) and [NN/g guidance on concise, necessary clarification](https://www.nngroup.com/articles/less-chat-more-answer/). Test design draws on dialogue-state tracking in [SGD](https://research.google/pubs/towards-scalable-multi-domain-conversational-agents/) and [MultiWOZ 2.4](https://aclanthology.org/2022.sigdial-1.34/); the local prompts are original, not copied benchmark dialogue.

Native place tools receive the previous typed trip, pending field/question and bounded recent dialogue, rather than only the latest place phrase. Contextually resolved facilities retain the verified record’s name/address in later turns. Exact repeats of previously validated rules are ignored when their old quote is not in the current correction; changed values still require current evidence.

### Missing places, device location and separate journeys

`npm run eval:edges -- --live` runs 13 original edge-case conversations (27 turns): missing origin/destination/both, vague location near a known landmark, invented place names, separate travellers/journeys and switching between trips with different times/line requirements. `--case="invented both"` selects one. It runs sequentially and stops at the first provider HTTP 429; the summary explicitly reports unrun turns. Results are saved in ignored `data/private/edge-evaluation*.json`. Do not run live suites concurrently with each other or load-test the shared free endpoint.

Separate journey requests are retained as a list of up to three requests. The rider chooses one by chat or the Trip buttons. Each keeps its own validated intent, date and preferences, and the list survives browser-local chat restoration. Ordered stops in one journey remain visits. Source request excerpts cannot be invented, and selecting a journey cannot reclassify the selection reply as a second journey.

Origin precision describes what the rider actually supplied, not whether a landmark can be looked up: being near Campus Hotel does not establish their position at Campus Hotel. They must supply a starting point in chat, in the controls, or on the map. Browser location is not requested; device labels are not treated as named-place searches, and legacy device coordinates are discarded on conversation restoration. Follow-up questions request a supplied street or stop. Invented names without factual identity evidence cannot select arbitrary real squares/streets via the semantic resolver.

A provider HTTP 429 starts a bounded cooldown; requests arriving during it do not call NVIDIA again. This avoids escalating an upstream throttling incident. The final edge-suite live rerun was incomplete because NVIDIA returned 429 after four successful turns; this is not a full live pass. Backend/frontend regressions and controlled browser tests cover the delivered state handling independently of provider availability.

### Additional follow-up checks

`npm run eval:edges -- --live --more` selects eight additional conversations (20 turns): retaining edits across separate-trip switches, manual-only origins, reversing direction, withdrawing a line without banning it, correcting contradictions, removing a visit, replacing an invented destination and filling a missing destination while retaining a deadline. The full edge suite now has 21 conversations / 47 turns. Evaluation defaults to a 60-second initial cooldown, a 45-second gap between provider calls, and at least 60 seconds between user turns. It stops immediately on HTTP 429. Set --initial-delay=, --call-gap= and --turn-gap= in milliseconds to change these test-only delays. Provider timing is recorded in ignored data/private/edge-call-timing.json; pacing waits are excluded from the actual HTTP timeout. The latest additional live run completed three turns successfully and was blocked on the fourth; 16 turns remain unverified live.

Exact local names/aliases with factual in-area coordinates skip the separate model scope request. Fuzzy matches and unfamiliar names retain scope verification. Selecting an unedited saved trip reuses its validated intent; co-occurring edits still enter interpretation. Unselected multi-trip excerpts do not receive an irrelevant global transport review.

Required line sets supply their own boarding lower bounds. A line mention such as tram 2 is not persisted as a separate numeric ride requirement. Derived transfer/goal settings are not promoted into user-authored constraints when the browser sends its next turn. Removing a line therefore recomputes the bound; explicit ride counts and manual control edits remain intact.

### Slow live edge-test follow-up (27 December 2026)

Tests run sequentially with 60 seconds initial cooldown, 45 seconds between provider responses and the next call, and 60 seconds between completed user turns. No HTTP 429 was observed in the cancellation or contradiction runs in this follow-up. This is observed test behavior, not a guarantee of future provider availability; production pacing is unchanged.

- Separate-trip switching: previously saved 5/5 user turns, 8 successful calls. That run included a much longer interruption gap, so it is weaker evidence for the configured pacing alone.
- Cancellation without banning: initial 1/2, final live retest 2/2 (4 calls). Fixed parser composition of a remove operation and replacement of the same required-line collection.
- Contradiction then correction: initially 1/2; final strengthened live test 2/2 (6 calls). The focused transport audit now expresses withdrawal of mode restrictions; its clears compose with broader checklist clears. Permission is distinguished from a required ride. Mode names mistakenly emitted in numbered-line fields no longer prevent independent transport verification.
- Backend regression suite: 236/236 passed.

The evaluator now rejects verification-unavailable replies even if they happen to ask about the expected field. `--trace-structured` optionally saves parsed structured trip JSON and stage names under ignored `data/private/edge-structured-*.json`; it excludes credentials and reasoning fields. Historical run logs and timing archives remain in `data/private/`. The remaining new edge conversations have not all been rerun live with this slower protocol; these results do not establish that the full suite passes.

### Broader behavioral evaluation

`npm run eval:robustness` validates/lists an original 72-conversation, 123-turn matrix without provider calls. `npm run eval:robustness -- --live --run=baseline-01` runs it sequentially against configured NVIDIA inference with 45-second call gaps and 60-second turn gaps. It checkpoints conversation state, refuses overlapping runs, stops on 429, and reports task, flow, verification and infrastructure failures separately. Unrun cases are never counted as passes. Use `--max-turns` and `--resume` to run bounded batches without losing dialogue history; a changed implementation, feed, selection or model requires a fresh run.

See [research, coverage, scoring and commands](docs/conversation-evaluation.md). Local tests validate the oracle as well as the application; they are not a live accuracy score. The initial wider smoke run passed 5/6 turns (2/3 whole conversations) and exposed an empty extraction that repeated a destination question. A focused, source-validated pending-answer recovery was added; the original failed result remains saved for comparison. Updated whole-application regression results: 257 backend, 36 frontend and 40 integration tests passed. Live matrix reports are saved separately under `data/private/robustness/`.

### Failure investigation and computation audit (27 December 2026)

The original full live matrix remains preserved. Its eight failed conversations were investigated and retested: 8/8 complete conversations and 11/11 turns passed after the fixes, with 17 successful NVIDIA calls. Fixes address source-backed origin precision, verified ordinal visit edits, stable factual landmark matching for typos, and a conflict-oracle false positive. Further defensive changes isolate validated intent state, reject malformed session token encodings, and release completed quota reservations. The line/count source guard now also handles Hungarian numbered-line forms.

Final local regressions: 287 backend, 36 frontend, 40 integration tests passed (363 total); frontend build and browser smoke checks passed. Lookup/index optimizations and conservative routing-loop changes were measured; memory-heavy caches without a justified improvement were removed. See the [audit findings, before/after measurements, research and limitations](docs/audit-2026-12-27.md). The fresh `audit-matrix-final-20261227` report validates the final implementation separately and is not included in the targeted score above.
