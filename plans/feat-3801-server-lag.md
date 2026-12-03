# Show how late the server ran (#3801, suggestion 5)

#3801: input arrived seconds late while the server used ~5 % of a core. Nothing on screen said "the
server is stalled" rather than "the agent is slow", and on Windows the load chip is not drawn at all
(no load average).

## Measuring

`server/infra/process/event-loop-lag.ts` runs `perf_hooks.monitorEventLoopDelay` and, every 10 s,
records the **longest** stall of that period, keeping the last six (a minute). The longest and not a
percentile: the histogram takes a reading every 20 ms, so a single 1.2 s stall is one reading among
hundreds and left p99 at 25 ms in a probe, while that one stall is the keystroke that arrived late.
The same probe reads 1205 ms with the maximum. A period with a stall of 250 ms or more is written to
the server log.

## Showing

- `GET /api/load` carries `lagMs`, the worst of the last minute (null before the first sample).
- `common/serverLag.ts` (pure): keeping the samples, reading the body, and the readout — nothing
  below 500 ms, amber from there, red from 2 s.
- The header shows `lag 1.2s` (`ServerLagGauge.vue`) only when it matters, on every platform. It
  rides on the load poll, so it goes stale with it.

## Not here

A global cap on concurrent git processes, polling off the input loop, Windows process priority.
