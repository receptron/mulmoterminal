// @vitest-environment node
// What keeps an implementer and its reviewer running with no browser open, joined to the timer that ends the others (#4310).
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createSessionLifecycle } from "../../../server/session/lifecycle.js";
import { activity, ptys } from "../../../server/session/registry.js";
import { keepIssueWork } from "../../../server/routes/issue-work-kept.js";
import type { IssueSession } from "../../../server/routes/issueSessions.js";
import type { ReviewLoop } from "../../../server/routes/reviewLoop.js";

const IMPLEMENTER = "0b7d2c1e-1111-4222-8333-944455556666";
const REVIEWER = "1c8e3d2f-2222-4333-8444-a55566667777";
const OTHER = "2d9f4e30-3333-4444-8555-b66677778888";
const A_DAY_MS = 24 * 60 * 60_000;

type Entry = NonNullable<ReturnType<typeof ptys.get>>;
const detached = (): Entry => ({ agent: "claude", cwd: "/w", ws: null, term: { kill: () => undefined } }) as unknown as Entry;

let sessions: Map<string, IssueSession>;
let loops: Map<string, ReviewLoop>;

beforeEach(() => {
  vi.useFakeTimers();
  sessions = new Map([
    [
      IMPLEMENTER,
      {
        ...{ session: IMPLEMENTER, parent: OTHER, repo: "o/r", issue: 7, agent: "claude", worktree: "/w", branch: "b" },
        ...{ startedAtMs: 1, finished: null, blockedTold: false, prUnreadable: 0 },
      },
    ],
  ]);
  loops = new Map([
    ["o/r#8", { repo: "o/r", pr: 8, author: IMPLEMENTER, reviewer: REVIEWER, workspace: "/review/8", rounds: [], running: false, launches: 0 }],
  ]);
  const { armReapForDetached } = createSessionLifecycle({
    publish: () => undefined,
    forgetTitle: () => undefined,
    sessionActivityPublisher: { publish: () => undefined, forget: () => undefined },
    workPhaseOf: () => null,
    forgetWorkPhase: () => undefined,
    forgetTerminalSize: () => undefined,
    forgetPaneMode: () => undefined,
  });
  keepIssueWork({ sessions, loops, isRunning: (session) => ptys.has(session) });
  [IMPLEMENTER, REVIEWER, OTHER].forEach((id) => {
    ptys.set(id, detached());
    armReapForDetached(id);
  });
});

afterEach(() => {
  ptys.clear();
  activity.clear();
  vi.useRealTimers();
});

const left = (): string[] => [...ptys.keys()];

it("keeps both for as long as the work goes on, and no other", () => {
  vi.advanceTimersByTime(A_DAY_MS);
  expect(left()).toEqual([IMPLEMENTER, REVIEWER]);
});

it("ends both once the implementer has finished", () => {
  const entry = sessions.get(IMPLEMENTER);
  if (entry) entry.finished = "merged";
  vi.advanceTimersByTime(A_DAY_MS);
  expect(left()).toEqual([]);
});

it("ends the reviewer alone once its review has ended", () => {
  loops.clear();
  vi.advanceTimersByTime(A_DAY_MS);
  expect(left()).toEqual([IMPLEMENTER]);
});
