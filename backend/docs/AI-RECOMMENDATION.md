# AI recommendation for Debrecen Radar

Research checked 24 December 2026. No credentialed inference or model accuracy
benchmark was performed. Core routing and the live map remain independent of AI.

## Decision

Build one small, bilingual **trip-preference interpreter**, not a general chatbot.
Its job is to make the existing rider controls easier to use. The timetable engine
remains responsible for route feasibility, departures, transfers and travel time.

A strong demo is: type a sentence, inspect the proposed settings, apply them, then
see real alternatives change on the map. This directly supports the app's purpose:
letting riders control which trade-offs they are prepared to make.

## Where AI helps

| Feature | Value | Recommendation |
|---|---|---|
| English/Hungarian sentence → editable preferences | Makes several controls accessible in one action | First AI feature |
| Clarify ambiguous intent | Prevents a preference being mistaken for a hard requirement | Include a short clarification state |
| Explain differences between computed trips | Useful, but most explanations can be generated with deterministic templates | Use templates first |
| Explain why no trip matched | Useful if grounded in actual re-runs with individual preferences relaxed | Compute counterfactuals in the routing engine first |
| Search known stops and landmarks | Existing text search is adequate for this city-sized dataset | No vector database needed |
| Predict bus movement or arrival times with an LLM | No appropriate training/calibration evidence; can fabricate certainty | Keep out of the model |
| General travel chatbot, autonomous agent or city knowledge RAG | Expands scope and costs without improving the core comparison | Defer |

## The interaction to build

1. Rider enters a short request in English or Hungarian.
2. Server resolves a small set of possible line/stop references from the actual feed.
3. Model returns a bounded JSON proposal. It cannot call arbitrary tools or routes.
4. Server validates types, ranges and references against the loaded timetable.
5. UI shows a proposed change list: for example, “Required line: 1”, “Walking limit:
   400 m”, “Extra time: 10 minutes”. Nothing is silently relaxed or searched.
6. Rider applies or edits the proposal and runs the normal trip search.
7. On timeout, quota exhaustion or invalid output, ordinary controls still work.

Illustrative request, not a measured model result:
“I must take tram 1. Keep walking under 400 metres; I can allow ten extra minutes.”

The proposal may contain `requiredLine: "1"`, `maxWalk: 400`, `extraMinutes: 10`.
The model must not produce arrival times or claim that this journey exists.

“Prefer line 1” is not equivalent to “must take line 1”. The current controls expose
a hard line requirement, so ambiguous soft preferences need clarification rather
than an automatic mapping. Likewise, “transfer at X” must mean an actual transfer,
not simply passing through that stop. Duplicate stop/platform names require an
explicit selection. Accessibility promises, verified step-free walking and precise
address-to-address paths are not supported by the current data and must not be inferred.

## Model and service recommendation

Start the credentialed evaluation with **`@cf/google/gemma-4-26b-a4b-it`** on
Cloudflare Workers AI. Its current model page exposes structured response formatting,
function calling and an OpenAI-style response schema. It is a candidate, not an
assertion that Hungarian accuracy or latency has already passed our tests.
[Cloudflare model documentation](https://developers.cloudflare.com/workers-ai/models/gemma-4-26b-a4b-it/).

The app's older default, `@cf/meta/llama-3.1-8b-instruct-fast`, now redirects to a
“model not available” catalog page. Do not copy the existing model ID into a new
production configuration without replacing it. The current request adapter also
expects the older `result.response` shape; a new model needs an adapter for its
`choices[0].message.content` response and tests.
[Current model catalog](https://developers.cloudflare.com/workers-ai/models/).

Cloudflare documents JSON mode, but explicitly says a model can fail to satisfy a
schema. A schema is an output aid, not a replacement for server validation.
[JSON mode documentation](https://developers.cloudflare.com/workers-ai/features/json-mode/).

Workers Free currently includes **10,000 Neurons/day**; requests fail after the
allowance is exhausted unless the account is upgraded. Keep the account on Free,
do not enable automatic paid fallback, and check eligibility when configuring the
model. Gemma's published rates are 9,091 neurons per million input tokens and
27,273 per million output tokens. An illustrative 800-input/100-output-token
request uses about 10 neurons, implying roughly 1,000 such requests/day if nothing
else consumes the allowance. This is arithmetic, not measured throughput or a
quota guarantee; long stop lists, reasoning tokens and retries reduce the count.
[Workers AI pricing](https://developers.cloudflare.com/workers-ai/platform/pricing/).

## Keep it inexpensive

- One inference per explicit “Suggest preferences” action. No calls on keystrokes,
  live vehicle refreshes, map gestures or normal routing requests.
- Shortlist stop references locally instead of sending all 678 records each time.
- Limit text length, output length, timeouts and concurrency. The existing server
  credential boundary and request cooldown are a useful starting point.
- Cache only validated public preference proposals with bounded memory and TTL.
  Avoid retaining raw personal text or precise coordinates.
- Never introduce a database for this feature alone.

## Evidence required before enabling it

Create a 40–60-case English/Hungarian set with paired requests and expected settings:
plain limits, Hungarian inflections, accented/unaccented names, hard versus soft
line preferences, transfers, contradictory requests and unsupported accessibility
claims. Include malformed output and prompt-injection attempts.

For supported unambiguous cases, target at least 95% correct field extraction.
Reject every out-of-range value and unknown reference. Ambiguous cases must request
clarification rather than make a guess. Measure p50/p95 latency and actual token
usage from provider responses on the Free account. Compare against the ordinary
controls: if the model adds friction, reduce scope or keep the feature disabled.

No keys are needed to continue designing the proposal/review UI or write these
validation cases. A key is required to measure real model quality and latency.
