# Super VL conversational architecture

The active app is `/Users/emmanuelkyeremeh/Documents/SAAS/Debrecen radar`.

The selected provider is NVIDIA Super VL (`nvidia/nemotron-3.5-super-vl-120b-a12b`). `AI_ARCHITECTURE=agent` selects `/api/chat`; the old extraction endpoint refuses stale clients while agent mode is active. Reload the browser after the change.

The model receives server-owned current trip state, the recent coherent native conversation/tool history, current Budapest time, timetable coverage and known line names. It can search factual places, edit a trip, calculate routes, preview bounded alternatives, read line patterns, inspect live vehicle snapshots and manage separate trips. It can select a verified route for the map and read upcoming stop departures without requiring a destination. Tool results return to the same conversation before the answer. The frontend renders the exact returned route result and retains generated prose on background route refreshes.

Trip state is stored in private per-owner/per-conversation files. Files are mode 0600 and are ignored by Git. Candidate endpoints must originate from factual lookup tools or manually supplied controls. Failed provider turns never commit partially applied changes. Separate trips have independent requirements and departure modes. GPS/IP-based user location is not used.

The provider client retains the existing thinking configuration, requests native function calling, and excludes private reasoning from retained messages. Its legacy `reasoning_budget:1536` is not a verified hard cap in the hosted API. The low-reasoning experiment was not promoted. A locked persistent account-wide ledger caps outbound model calls at 32/minute; each tool follow-up consumes a reservation. Provider 429/503 triggers a shared cooldown. There is no automatic paid/provider fallback and no retry loop. Map refreshes and local router calls do not consume LLM requests.

`inspect_no_match` only previews alternatives and preserves the selected trip. The UI displays an independent notice for partial alternative searches; active plan search completeness is also displayed independently of generated prose. The server creates proposal IDs for previews and refuses all same-turn updates after a preview. Applying a proposal requires a subsequent user turn; the assistant must ask before applying relaxed constraints. No-match is distinct from incomplete search and out-of-coverage service dates.

Verification should distinguish mocked tests from live evaluation. New tests cover native tool/result history, missing origins, fabricated candidate IDs, departure edits, transactional rollback, persisted state, ownership isolation, multiple trips, preview isolation, validation, reasoning settings and provider cooldown. Real browser verification uses Super VL and the actual timetable router, including a page reload between follow-ups.

This is the initial conversational controller, not an assertion that all open-ended requests or every model-selected interpretation is correct. Provider capacity, approximate walking links, timetable date coverage and bounded route search remain material limits.

Chat route snapshots do not silently re-plan in the background: the displayed route remains the exact result the model saw. Live vehicle positions continue polling independently. A subsequent user request computes a fresh route; manually planned routes retain their existing refresh behavior. Endpoint diagnostics label origin and destination walking separately to prevent an aggregate access distance being misattributed.

Private attempt traces record only public assistant messages, tool arguments and tool results, so failures can be diagnosed without reconstructing hidden reasoning. They do not contain provider private reasoning fields or API keys.


## Round trips, deadlines and grounded route presentation

`plan_round_trip` computes both legs from known endpoints, the outbound departure and a user-supplied stay; it saves a linked return. Changed stays recompute the pair, return search starts round upward, and explicit cancellation removes the linked return. Selecting saved trips restores their verified render rather than requiring another timetable search.

`update_trip` accepts a saved `tripId`, a name, and a distinct `arrivalDeadline: {date,time}`. Explicit IDs select only trips owned by the current conversation. Use the deadline together with departure for dual bounds; clear it when cancelled. Clearing optional metadata must delete it from the saved object, not just a cloned edit.

The model writes qualitative conversational prose and `[[route:option-1]]` references. Route numbers/times are rendered from the actual result. Unreferenced numeric paragraphs in route-bearing replies are omitted without another provider request; this is not a general factual verifier for city/no-match answers.


## Atomic edit and planning

`update_trip` accepts optional `replan: true`. It applies a validated edit and calls the existing factual planner in one native tool operation, so the model need not request `plan_trip` separately. Add a user-supplied `stayMinutes` (0–240 whole minutes) with `replan: true` to compute a linked outbound/return pair. Stay-only edits can still use `plan_round_trip`. Omit replan when asking for missing details, remembering a background trip, or cancelling only the return while retaining the outward map. Existing separate tools and saved conversations remain compatible.

The combined operation snapshots trip state and presentation state before selecting/editing a trip. If edit validation or planning throws, both are restored before the error returns to the model. Provider failure later in the turn still rolls back the entire turn. Missing information, factual endpoint provenance, ownership, hard constraints and preview consent use the existing guards; this feature does not bypass unresolved-place protection. It emits the existing planner and routes-found progress stages.

A small live paired evaluation on 2026-12-29 used 50 model requests before versus 41 after across 15 turns per version. Median latency was essentially unchanged (19.460 versus 19.424 seconds), and total time increased in that sample. This is a demonstrated request-count reduction, not a proven latency improvement. An initial baseline provider timeout was retained separately; the completed fresh run and four additional clarification turns had no provider errors or throttling.


## Streaming and temporary route display

Provider requests use SSE with usage reporting. The client accumulates native tool calls and public content, ignores dedicated reasoning fields, and rejects malformed/truncated streams. Model, reasoning configuration, queue, and shared rate limiter are unchanged.

The agent emits versioned `route_draft` and `answer_draft` progress events. Only the active factual planner render can become a route draft. Every tool execution invalidates previous drafts. Closed public paragraphs are checked by the existing grounded route presentation rules before display; no public route prose streams before factual route results. These checks are not a general factual verifier. Short replies may produce text only at completion.

Frontend draft state is ephemeral and revision guarded, with disabled route cards and a map preview. Only successful final responses commit state. Errors remove drafts and restore the previous committed display; drafts never enter saved dialogue. Dedicated private reasoning is neither displayed nor persisted.

## Ordered visits and adversarial coverage

Intermediate point visits honor the configured per-walk allowance and total walking budget rather than a fixed 250 m stop radius. Visits are explicit itinerary events even with zero dwell, allowing a different vehicle on the same line after a visit without permitting gratuitous same-line transfers.

Ordered visits receive an automatic maximum of eight transfers and nine rides per vehicle type when the user has not supplied those caps. Explicit caps remain unchanged. Other ordinary defaults remain six rides per type. Transfer validation and controls support 0–8. Required lines, modes, walking, duration, exclusions and visit order still apply across the complete journey.

When the monolithic forward search finds no complete option, a bounded ordered-leg fallback uses the same factual router. It keeps up to three candidate prefixes and makes at most twelve leg searches. Each leg consumes the remaining global walking, time and ride budgets. Completed itineraries are independently checked against global requirements. Its results are flagged searchLimited: feasible does not mean optimal or exhaustive. Arrive-by visits retain the existing search; the forward fallback is not used for them. Footpaths and venue access remain approximate.

A measured access-walking shortfall can be explained immediately. Failure presentation retains requested visit identities, reports checked budgets and offers a relevant question. It does not expose unsupported model claims or assert all-day impossibility. Changing the user's cap still requires authorization.

search_places defaults to purpose requested. Optional purpose context is read-only background information: it neither registers endpoint candidates nor changes unresolved requested-place guards. The planner finds boarding stops itself. A missing informational lookup must not poison an otherwise resolved trip, while an unresolved requested destination must still block substitution.

Adversarial fixtures include off-stop distances, stays, same-line returns, seven rides, globally enforced hard caps, a frozen real DKV airport/BMW witness and background-lookup attacks. Expected schedules are authored or frozen independently of the tested router. These regression fixtures are not a broad reliability score.

## Conversational failure references

No-match prose uses checked references: `[[failure:summary]]`, `[[failure:walking]]`, `[[failure:preview-1]]` (and other numbered previews), `[[failure:next]]`, and optional `[[failure:limits]]` / `[[failure:deadline]]`. The model can add concise qualitative prose. Numerical and common unsupported causal claims in unreferenced paragraphs are filtered. This is a limited presentation guard, not a universal factual verifier.

The default reply omits diagnostic dumps. Failed previews are not re-offered as the next step. Proposals carry `found`; only found:true can be applied on a subsequent turn. Old unmarked proposals need refreshing. Identical preview settings reuse the existing factual result without another router call. An accepted different-time suggestion needs a concrete new time; a vague 'sure' must not change visit identities, walking caps or departure time.
