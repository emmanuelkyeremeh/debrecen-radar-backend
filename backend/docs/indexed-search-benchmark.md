# Indexed search prototype — local only

This is an incremental optimization of the existing multicriteria router, NOT a completed implementation of RAPTOR or rRAPTOR. No deployment or push was performed.

Implemented stop-to-trip boarding index, relevant-trip selection per transfer round (preserving timetable order and overtaking services), search-work counters, explicit truncation reasons, no global cross-requirement label truncation, bounded flexible-departure sampling, and suppression of the reported unsupported failure claim. Existing mandatory-mode/line state remains intact. Sampling is explicitly not exhaustive and does not prove impossibility. Flexible today starts at the current Budapest clock, never earlier today. Ordinary hard constraints and time limits remain unchanged.

Measured two strategies with a 10-second per-search budget, the same old bundled timetable (coverage through Dec 31), 256 MiB old-space cap, three repetitions per case, sequential separate Node processes. This is not a comparison with the untouched original engine: scan and indexed share the prototype's state-retention and reporting changes. No AI, live feeds or Render CPU throttling included.

| Query | Scan median | Indexed median | Trip scans scan/indexed |
| --- | ---: | ---: | ---: |
| ordinary | 251 ms | 246 ms | 1854 / 1533 |
| Campus Hotel → Nagyerdei park, lines 1 and 2, trolley required | 4936 ms | 5134 ms | 3942 / 3374 |

Both strategies return two ordinary options and six constrained options. The constrained prototype used a longer benchmark budget than the default app: do not infer that the app's default 1.8-second budget now reliably solves this query. Reported incomplete status includes candidate-label pruning as well as time limits. Memory samples peak around 426 / 422 MiB. No meaningful speed improvement is demonstrated. More efficient requirement-state expansion remains necessary before a production performance claim. The actual current Render feed differs from this archived local feed.

482 backend tests pass, including indexed-vs-scan equivalence on a known transfer witness, pruning unreachable trips, and a known later-departure witness. These are not an exhaustive independent oracle for the real timetable.

Local benchmark commands from app root:

```
npm run benchmark:search -w backend -- scan
npm run benchmark:search -w backend -- indexed
```

Optional env: RADAR_BENCH_FEED=absolute-feed-path, RADAR_BENCH_DATE=YYYY-MM-DD, RADAR_BENCH_OUTPUT=output-json-path. Commands print CPU time, wall time, RSS, candidate/stop/label counts and route summaries. They make no provider calls. The benchmark defaults to the archived Dec 31 fixture date; choose a date covered by the feed.
