# Gemini integration — 28 December 2026

The backend reads `GEMINI_API_KEY` from its server-only `.env`. Provider selection is explicit (`AI_PROVIDER=gemini`), and there is no automatic NVIDIA/Cloudflare/model fallback. Existing credentials remain available for an explicit rollback. The key is not present in the production frontend assets, and `.env` is ignored by git.

## API and model

The adapter uses Google's documented OpenAI-compatible REST endpoint. The running environment now explicitly selects `gemini-3.5-flash-lite` with LOW reasoning enabled, after a successful live dialogue and browser/routing verification. Previous diagnostics explicitly selected Flash/Hydrogen; there is still no automatic model fallback. An initial Hydrogen connection check worked, but its full-schema request returned HTTP 400 and a later compact-schema request returned a documented HTTP 503 high-demand error. Those failed evaluations are preserved; they are not passing conversation tests. Flash was selected explicitly afterward, not through an automatic fallback.

Large equal-shape discriminated rule unions are compacted in the schema sent to Gemini, and bounds that caused Google’s constraint compiler to reject the request are omitted from generation-only constraints. The application's exact field/value types, bounds, source quotations, place IDs and route constraints are still validated by the existing checklist/intent layers before any edit is applied. Tool calls use the same factual place tools as NVIDIA. Only opaque continuation signatures are retained from provider metadata; private reasoning text is not retained or returned.

Both the OpenAI-compatible and native Gemini endpoints subsequently returned HTTP 503 high-demand errors for the full Flash request, including a JSON-only diagnostic without schema compilation. This rules out claiming a completed live conversation test. Requests were stopped; no provider HTTP 429 was observed.

## Verified working model

After Flash-Lite returned the specific HTTP 400 “too many states” schema error, the generation schema was simplified while retaining all application validation. `gemini-lite-simple-grammar-20261228` completed 3/3 live turns with four HTTP 200 calls. `gemini-live-browser.json` then passed the complete real browser / real Gemini / real router flow at 19:00, current Budapest time and 20:00, with six route options returned for each. This establishes that tested conversation end to end; it is not a full-suite robustness claim.

## Rate protection

Every internal model call passes through a persistent rate ledger shared by the dev server and live evaluations (`data/private/gemini-rate.json`). File locking/atomic replacement coordinate processes on the same filesystem. The ledger stores only model names, counts, timestamps and estimated input-token reservations, not keys or conversations.

Generic conservative defaults (overridden per model for this project):

- 3 model calls per minute, evenly spaced; calls run serially inside the interpreter.
- 20,000 estimated input tokens per rolling minute.
- 16 model calls per Pacific calendar day, including extraction, audits and place tools.
- Provider HTTP 429 pauses subsequent calls across processes, respects Retry-After/retry details, and blocks daily quota violations until the next Pacific day. HTTP 503 capacity errors also pause subsequent calls for at least 60 seconds and preserve their 503 status. No automatic retry of the failed HTTP request occurs.
- Requests waiting for evaluation pacing do so before reserving quota, so the reservation timestamp reflects actual dispatch.

The user’s AI Studio screenshot confirms 5 RPM / 250K TPM / 20 RPD for Hydrogen and Flash, and 15 RPM / 250K TPM / 500 RPD for Flash-Lite. GEMINI_RATE_LIMITS overrides the generic settings with 4 RPM / 200K TPM / 16 RPD for each larger model and 10 RPM / 200K TPM / 400 RPD for Flash-Lite. These application caps leave headroom and do not guarantee Google capacity. Google applies project/model quotas; other apps sharing the project and provider quota/capacity changes are outside this ledger. Input tokens are conservatively estimated without extra countTokens requests. Multiple deployed replicas need a shared quota service rather than separate local disks.

The evaluation runner also waits 45 seconds between completed provider calls and 60 seconds between user turns, with a 60-second initial delay. It stops on the first provider/rate error and records unrun cases as unrun. There are no concurrent live evaluation runs.

## Immediate departure

The schema now represents `departNow: true` as a source-backed action. Merging it clears old date, time, arrival deadline/window and inherited latest-departure objective while preserving locations, lines and walking preferences. The UI switches to its existing current-Budapest-time routing mode. It never uses the model's guessed current clock. A later scheduled clock removes immediate-departure mode. Saved-chat restoration and subsequent UI control synchronization preserve the mode.

## Validation

- Final local suite: 370 backend + 40 frontend + 40 integration tests passed (450 total). See `data/private/gemini-working-model-tests.log`.
- Production frontend build passed (existing large-bundle advisory remains).
- Isolated mocked-response browser check passed: 19:00 -> actual Budapest now -> IndexedDB reload -> 20:00; endpoints retained; no device-location calls or page errors. This is UI/state validation, not live model accuracy.
- Live model reports are under `data/private/robustness/`. Read status/counts before claiming success. The selected suite covers the reported street-to-street exchange and now/reschedule replies, exploration-window follow-ups, invented-place recovery and outside-city recovery.

## Official sources

- https://aistudio.google.com/docs/openai
- https://aistudio.google.com/docs/models/gemini-3.8-flash
- https://aistudio.google.com/docs/models/gemini-4-hydrogen
- https://aistudio.google.com/docs/structured-output
- https://aistudio.google.com/docs/rate-limits
- https://aistudio.google.com/docs/thinking

## Earlier live diagnostics (preserved failed runs)

- The key and model-list request succeeded; a small real Hydrogen structured request returned valid JSON.
- `gemini-conversations-20261228`: stopped at HTTP 400 before any assessed turn.
- `gemini-conversations-compact-20261228`: stopped at HTTP 503 high demand before any assessed turn.
- `gemini-flash-conversations-20261228`: stopped at HTTP 503 high demand before any assessed turn; all ten selected turns remained unrun.
- `gemini-native-probe.json` and `gemini-json-mode-probe.json`: native Flash full-prompt probes returned the same HTTP 503 high-demand error.
- No HTTP 429 was observed during this integration. This is not a guarantee of future quota availability.
- The earlier ten selected turns remained unrun in those failed reports. The later three-turn working Flash-Lite result is reported separately above; it does not establish general conversation quality. Resume live evaluation only when provider capacity is available, with a new run ID if server code changed.
