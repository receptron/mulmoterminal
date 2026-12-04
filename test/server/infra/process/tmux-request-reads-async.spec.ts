// @vitest-environment node
//
// The session lists, the occupancy check and the worktree pages ask tmux on every poll, so the
// reads they use must not hold the server while tmux answers (#3851): on a host where starting tmux
// is slow, a sync read there stalled typing in every cell. The async forms must go through the
// async spawn only, and must answer exactly what the sync forms (kept for the boot sweep and the
// idle reap) answer from the same tmux output.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { seededRandom } from "../../../helpers/seededRandom.js";

interface Captured {
  status: number | null;
  stdout: string;
  stderr: string;
}

const spawns = vi.hoisted(() => ({
  sync: vi.fn<(bin: string, args: string[]) => Captured>(() => ({ status: 0, stdout: "", stderr: "" })),
  async: vi.fn<(bin: string, args: string[]) => Promise<Captured>>(async () => ({ status: 0, stdout: "", stderr: "" })),
}));

vi.mock("../../../../server/infra/process/spawnCapture.js", () => ({ spawnCapture: spawns.sync, spawnCaptureAsync: spawns.async }));

const tmux = await import("../../../../server/infra/process/tmux.js");

const READS = [
  { name: "tmuxAttachedCounts", sync: tmux.tmuxAttachedCounts, async: tmux.tmuxAttachedCountsAsync, unanswered: null },
  { name: "tmuxSessionActivity", sync: tmux.tmuxSessionActivity, async: tmux.tmuxSessionActivityAsync, unanswered: null },
  { name: "tmuxListSessionIds", sync: tmux.tmuxListSessionIds, async: tmux.tmuxListSessionIdsAsync, unanswered: [] },
] as const;

const SEED = 3851;
const CASES = 200;
const MAX_LINES = 6;
const NAMES = ["mt-a", "mt-b", "mt-c1", "other", "mt-", "x-mt-a", ""];
const TAILS = ["", " 1700000000", " 12", " abc", " -5", "  42"];
const STATUSES = [0, 0, 0, 1, null];

const tmuxOutput = (random: ReturnType<typeof seededRandom>): Captured => {
  const lines = Array.from({ length: random.below(MAX_LINES) }, () => `${random.pick(NAMES)}${random.pick(TAILS)}`);
  return { status: random.pick(STATUSES), stdout: lines.join(random.pick(["\n", "\r\n"])), stderr: "" };
};

const comparable = (value: unknown): unknown => (value instanceof Map ? [...value.entries()] : value);

describe("tmux reads a request makes", () => {
  beforeEach(() => {
    spawns.sync.mockReset();
    spawns.async.mockReset();
  });

  it.each(READS)("$name: the async form spawns asynchronously only, with the sync form's arguments", async (read) => {
    spawns.sync.mockReturnValue({ status: 1, stdout: "", stderr: "" });
    spawns.async.mockResolvedValue({ status: 1, stdout: "", stderr: "" });
    read.sync();
    const syncArgs = spawns.sync.mock.calls.map(([bin, args]) => [bin, args]);
    spawns.sync.mockClear();
    await read.async();
    expect(spawns.sync).not.toHaveBeenCalled();
    expect(spawns.async.mock.calls.map(([bin, args]) => [bin, args])).toEqual(syncArgs);
  });

  it.each(READS)("$name: an unanswered tmux reads as $unanswered, and does not reject", async (read) => {
    spawns.async.mockResolvedValue({ status: 1, stdout: "", stderr: "no server running" });
    await expect(read.async()).resolves.toEqual(read.unanswered);
  });

  it.each(READS)("$name: the async form answers what the sync form answers from the same output", async (read) => {
    const random = seededRandom(SEED);
    // Each case consumes both queued outputs before its first await, so running them together pairs them correctly.
    const mismatches = await Promise.all(
      Array.from({ length: CASES }, async () => {
        const output = tmuxOutput(random);
        spawns.sync.mockReturnValueOnce(output);
        spawns.async.mockResolvedValueOnce(output);
        const expected = comparable(read.sync());
        const actual = comparable(await read.async());
        return JSON.stringify(expected) === JSON.stringify(actual) ? null : { output, expected, actual };
      }),
    );
    expect(
      mismatches.filter((m) => m !== null),
      `seed ${SEED}`,
    ).toEqual([]);
  });
});
