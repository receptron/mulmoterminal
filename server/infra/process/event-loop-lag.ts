// Samples how late the server's event loop runs (#3801). A server that computes little can still
// answer a keystroke seconds late when something blocks its loop (process creation on a loaded
// Windows machine, for one), and the server's own CPU does not show it. This is the number that does.
import { monitorEventLoopDelay } from "node:perf_hooks";
import { lagOf, withSample } from "../../../common/serverLag.js";

const SAMPLE_MS = 10_000;
const RESOLUTION_MS = 20;
const NS_PER_MS = 1e6;
/** A period whose longest stall reaches this is written to the log, so it can be found afterwards. */
const LOG_FROM_MS = 250;

const state: { samples: number[]; timer: ReturnType<typeof setInterval> | null } = { samples: [], timer: null };

/** Start sampling. Called once at boot; a second call does nothing. */
export function startEventLoopLag(): void {
  if (state.timer) return;
  const histogram = monitorEventLoopDelay({ resolution: RESOLUTION_MS });
  histogram.enable();
  state.timer = setInterval(() => {
    // The longest stall, not a percentile: the histogram takes a reading every RESOLUTION_MS, so one
    // 1.2 s stall is one reading among hundreds and leaves p99 at a few ms — yet that one stall is
    // exactly the keystroke that arrived a second late.
    const longestMs = histogram.max / NS_PER_MS;
    histogram.reset();
    state.samples = withSample(state.samples, longestMs);
    if (longestMs >= LOG_FROM_MS) console.warn(`[server] event loop stalled for ${Math.round(longestMs)} ms in the last ${SAMPLE_MS / 1000} s`);
  }, SAMPLE_MS);
  state.timer.unref();
}

/** The longest stall of the last minute, in ms, or null before the first sample. */
export const serverLagMs = (): number | null => lagOf(state.samples);
