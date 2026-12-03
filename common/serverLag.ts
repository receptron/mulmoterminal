// How long the server's event loop has been late (#3801): the gap between "the server is stalled"
// and "the agent is slow". The server samples it; the header shows it when it matters. Shared
// because both sides decide from it.

import { isRecord } from "./isRecord.js";

/** Samples kept, each the longest stall of one sampling period; the reading is the worst of them. */
export const LAG_SAMPLES_KEPT = 6;
/** Below this the header shows nothing: a lag a person cannot feel is not news. */
export const LAG_SHOWN_MS = 500;
/** From here it is drawn as a problem rather than a warning. */
export const LAG_BAD_MS = 2000;

/** The kept samples with `next` added, the oldest dropped past `keep`. Pure. */
export function withSample(samples: readonly number[], next: number, keep: number = LAG_SAMPLES_KEPT): number[] {
  if (!Number.isFinite(next) || next < 0) return [...samples];
  return [...samples, next].slice(-Math.max(1, keep));
}

/** The reading: the worst recent sample, or null before there is one. */
export const lagOf = (samples: readonly number[]): number | null => (samples.length > 0 ? Math.max(...samples) : null);

/** The lag in a `GET /api/load` body, or null when there is none or it is not a number. */
export function readLagMs(body: unknown): number | null {
  if (!isRecord(body)) return null;
  const { lagMs } = body;
  return typeof lagMs === "number" && Number.isFinite(lagMs) && lagMs >= 0 ? lagMs : null;
}

export type LagTone = "amber" | "err";

/** What the header draws for a lag: nothing below LAG_SHOWN_MS, else the seconds and a tone. */
export function lagReadout(lagMs: number | null): { seconds: string; tone: LagTone } | null {
  if (lagMs === null || lagMs < LAG_SHOWN_MS) return null;
  return { seconds: (lagMs / 1000).toFixed(1), tone: lagMs >= LAG_BAD_MS ? "err" : "amber" };
}
