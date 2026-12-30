# Bounded outing requests

The reported source was: “Between 10am tomorrow and 1pm tomorrow, I want to explore debrecen. which buses do you recommend?”

## Reproduction

`explore-window-before` failed the original turn. The actual structured NVIDIA response retained the exploration objective and extracted 10:00 and 13:00, but encoded them as two `time` rules. Repair emitted `time` plus `arrivalDeadline`; validation still rejected them as conflicting clocks. No endpoint was invented. The failure was a missing representation for a normal bounded outing, followed by an unhelpful generic verification question.

## Change

A source-quoted `timeWindow: {start, end}` rule represents an outing interval independently of a single-clock correction. The conversation stores both bounds; the router receives the starting clock and the interval in minutes as its hard search horizon. A separately requested shorter duration remains a stricter bound. Dates refer to the starting day. Clock-only departure changes update the start while retaining the end. An explicit arrival-deadline switch, withdrawal or trip reset removes the old window. Manual clock controls preserve the same state contract.

An open exploration request retains its time window and asks for a manually supplied starting point. Once that is known, it asks whether to return there or finish elsewhere. The application does not invent an origin, a destination, or device coordinates. Asking for bus recommendations does not impose an exclusive bus restriction; an explicit “buses only” still does.

The existing planner supports 10–240 minute horizons. A window outside that range prompts a time adjustment before routing; it is not silently shortened. A clock interval crossing midnight uses the following-day end. This is not a general multi-day itinerary planner or a new sightseeing points-of-interest recommendation system.

## Follow-up evidence isolation

The first live recheck passed the initial window and origin/mode reply, but failed the return-to-start reply. Its model output identified the correct destination, then re-emitted old settings and a newly hallucinated unsupported-transport label quoted from an earlier user message. The validator rejected the whole update. Report `explore-window-after` records the failure (3/4 turns passed).

Checklist rules, mode claims and ride counts are deltas: a quotation found only in earlier user history cannot introduce or change a setting in the current turn. Such stale claims are ignored while the saved state is retained. Current quotations remain active even if similar language appeared earlier; fabricated or assistant-only evidence still fails validation. Place references continue to use conversation history. Both captured failing responses now replay successfully without relaxing current-turn evidence validation.

## Verification

- 341 backend, 39 frontend and 40 integration tests passed (420 total).
- Production frontend build passed; existing large bundle advisory remains.
- Direct published-timetable check: Campus Hotel -> Campus Hotel, 2026-12-29 10:00, buses only, 180 minutes, max 5 transfers, max 800m walking: six options, no search cutoff. This confirms feasibility within that particular budget and timetable, not scenic quality or production capacity.
- Final live model recheck: `data/private/robustness/explore-window-final.json` and `.md`. Completed: 4/4 turns passed across both complete conversations; seven HTTP 200 responses, no rate-limit responses. Requests use the configured Nemotron model with the established 45-second provider gap and 60-second turn gap. It includes the source prompt, start/mode follow-up, return-to-start follow-up, and a distinct departure-plus-deadline point-to-point request.

The earlier broader run `semantic-corrections-matrix-final` stopped at a provider HTTP 502 after 10 passing turns; 113 of 123 remained unrun. It is not a complete passing matrix.

The permanent catalogue now has 79 conversations / 133 turns in 26 categories, including seven exploration conversations (ten turns). Catalogue validation is not live model evaluation.
