// @vitest-environment node
//
// The cleanup button runs the idle sweep while answering a request, so its tmux reads must not hold
// the event loop (#3851). The async sweep must read through the async spawn only, and decide exactly
// what the sync sweep (kept for boot and the timer) decides from the same tmux answers.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { seededRandom } from "../../../helpers/seededRandom.js";

interface Captured {
  status: number | null;
  stdout: string;
  stderr: string;
}

const spawns = vi.hoisted(() => ({
  sync: vi.fn<(bin: string, args: string[]) => Captured>(),
  async: vi.fn<(bin: string, args: string[]) => Promise<Captured>>(),
}));

vi.mock("../../../../server/infra/process/spawnCapture.js", () => ({ spawnCapture: spawns.sync, spawnCaptureAsync: spawns.async }));

const { sweepIdleSessions, sweepIdleSessionsAsync } = await import("../../../../server/session/reaping/reap-idle-sessions.js");
const { keepForWork } = await import("../../../../server/session/kept-for-work.js");

const SEED = 3852;
const CASES = 100;
const MAX_SESSIONS = 5;
const IDLE_DAYS = 1;
const NOW_MS = 2_000_000_000_000;
const NOW_SECONDS = NOW_MS / 1000;
const DAY_SECONDS = 24 * 60 * 60;
const IDS = [
  "11111111-1111-1111-1111-111111111111",
  "22222222-2222-2222-2222-222222222222",
  "33333333-3333-3333-3333-333333333333",
  "undefined",
  "44444444-4444-4444-4444-444444444444",
];
const AGES_SECONDS = [0, 60, 2 * DAY_SECONDS, 30 * DAY_SECONDS];
const STATUSES = [0, 0, 0, 1];

interface TmuxState {
  names: Captured;
  activity: Captured;
  clients: Captured;
  killStatus: number;
}

const scenario = (random: ReturnType<typeof seededRandom>): TmuxState => {
  const ids = IDS.slice(0, random.below(MAX_SESSIONS) + 1);
  const answered = (stdout: string): Captured => ({ status: random.pick(STATUSES), stdout, stderr: "" });
  const clients = ids.filter(() => random.below(3) === 0).map((id) => `mt-${id}`);
  return {
    names: answered(ids.map((id) => `mt-${id}`).join("\n")),
    activity: answered(ids.map((id) => `mt-${id} ${NOW_SECONDS - random.pick(AGES_SECONDS)}`).join("\n")),
    clients: answered(clients.join("\n")),
    killStatus: random.pick(STATUSES),
  };
};

const answer = (state: TmuxState, args: string[]): Captured => {
  const command = args.slice(2);
  if (command[0] === "list-clients") return state.clients;
  if (command[0] === "list-sessions") return command.at(-1)?.includes("session_activity") ? state.activity : state.names;
  if (command[0] === "kill-session") return { status: state.killStatus, stdout: "", stderr: "" };
  return { status: 0, stdout: "tmux 3.6a", stderr: "" };
};

const isListing = (args: string[]): boolean => args.includes("list-sessions") || args.includes("list-clients");

describe("sweepIdleSessionsAsync", () => {
  beforeEach(() => {
    spawns.sync.mockReset();
    spawns.async.mockReset();
  });

  it("reads tmux through the async spawn only", async () => {
    const state = scenario(seededRandom(SEED));
    spawns.sync.mockImplementation((_bin, args) => answer(state, args));
    spawns.async.mockImplementation(async (_bin, args) => answer(state, args));
    await sweepIdleSessionsAsync(NOW_MS, IDLE_DAYS);
    expect(spawns.sync.mock.calls.filter(([, args]) => isListing(args))).toEqual([]);
    expect(spawns.async.mock.calls.filter(([, args]) => isListing(args))).toHaveLength(3);
  });

  it("decides what the sync sweep decides from the same tmux answers", async () => {
    const random = seededRandom(SEED);
    const states = Array.from({ length: CASES }, () => scenario(random));
    const outcomes = new Set<string>();
    const mismatches = await states.reduce<Promise<unknown[]>>(async (pending, state) => {
      const found = await pending;
      spawns.sync.mockImplementation((_bin, args) => answer(state, args));
      spawns.async.mockImplementation(async (_bin, args) => answer(state, args));
      const expected = sweepIdleSessions(NOW_MS, IDLE_DAYS);
      const actual = await sweepIdleSessionsAsync(NOW_MS, IDLE_DAYS);
      if (expected.reaped.length) outcomes.add("reaped");
      (["heldBack", "recent", "unclear"] as const).filter((kind) => expected[kind] > 0).forEach((kind) => outcomes.add(kind));
      return JSON.stringify(expected) === JSON.stringify(actual) ? found : [...found, { state, expected, actual }];
    }, Promise.resolve([]));
    expect(mismatches, `seed ${SEED}`).toEqual([]);
    expect([...outcomes].sort(), "the generated cases reach every decision").toEqual(["heldBack", "reaped", "recent", "unclear"]);
  });
});

// An implementer waits for days with nobody attached and nothing written (#4308).
it("spares a session kept for its work, and no other", () => {
  const [atWork, idle] = IDS;
  const listed = (lines: string[]): Captured => ({ status: 0, stdout: lines.join("\n"), stderr: "" });
  const state: TmuxState = {
    names: listed([`mt-${atWork}`, `mt-${idle}`]),
    activity: listed([`mt-${atWork} 1`, `mt-${idle} 1`]),
    clients: listed([]),
    killStatus: 0,
  };
  spawns.sync.mockImplementation((_bin, args) => answer(state, args));
  keepForWork("spec", (session) => session === atWork);
  expect(sweepIdleSessions(NOW_MS, IDLE_DAYS)).toMatchObject({ reaped: [idle], heldBack: 1 });
  keepForWork("spec", () => false);
  expect(sweepIdleSessions(NOW_MS, IDLE_DAYS).reaped).toEqual([atWork, idle]);
});
