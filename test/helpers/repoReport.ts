// Pull requests for the bottleneck report specs. PR 1 is open from h(0) to its merge at h(10).
import type { Check, EventKind, PrEvent, PullRequest } from "../../server/skills/mulmoterminal-repo-report/turns.mjs";

export const HOUR = 3_600_000;
export const MINUTE = 60_000;
export const DAY = 24 * HOUR;
export const T0 = Date.parse("2026-06-01T00:00:00Z");
export const h = (hours: number): number => T0 + hours * HOUR;

export const pr = (over: Partial<PullRequest> = {}): PullRequest => ({
  ...{ number: 1, title: "feat: x", isDraft: false, association: "OWNER", size: 10, cut: false, author: "ann", authorIsBot: false, mergedBy: "ann" },
  ...{ createdAt: h(0), updatedAt: h(10), mergedAt: h(10), endAt: h(10), bugLabel: false, baseId: "base", headId: "head", files: [], events: [], commits: [] },
  ...over,
});
export const event = (kind: EventKind, at: number, login: string, over: Partial<PrEvent> = {}): PrEvent => ({
  kind,
  at,
  login,
  bot: false,
  target: null,
  team: false,
  review: null,
  ...over,
});
/** A run of the check `test` that passed. */
export const check = (start: number, end: number, over: Partial<Check> = {}): Check => ({
  name: "test",
  triggered: start,
  start,
  end,
  failed: false,
  passed: true,
  cancelled: false,
  running: false,
  ...over,
});
