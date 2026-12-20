// @vitest-environment node
// The runner's branches no real process on this host can take: Windows, where a pid names nothing
// once its process has exited, and a child that never reports its exit after being killed.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";

const fake = vi.hoisted(() => ({ killTree: vi.fn(), children: [] as unknown[] }));
vi.mock("../../../server/git/kill-tree", () => ({ killTree: fake.killTree, spawnsOwnGroup: false }));
vi.mock("node:child_process", async (original) => ({
  ...(await original<typeof import("node:child_process")>()),
  spawn: vi.fn(() => {
    const child = Object.assign(new EventEmitter(), { pid: 4242, stderr: new PassThrough() });
    fake.children.push(child);
    return child;
  }),
}));
const { runBounded } = await import("../../../server/office/runBounded");

interface FakeChild extends EventEmitter {
  stderr: PassThrough;
}
const isFakeChild = (value: unknown): value is FakeChild => value instanceof EventEmitter && "stderr" in value && value.stderr instanceof PassThrough;
const lastChild = (): FakeChild => {
  const child = fake.children.at(-1);
  if (!isFakeChild(child)) throw new Error("no child was spawned");
  return child;
};

beforeEach(() => {
  vi.useFakeTimers();
  fake.killTree.mockClear();
});
afterEach(() => vi.useRealTimers());

describe("runBounded where a process has no group of its own (Windows)", () => {
  it("leaves a child that exited on its own alone: its pid no longer names anything", async () => {
    const run = runBounded("soffice.exe", [], 1_000);
    lastChild().emit("exit", 0);
    expect(await run).toEqual({ status: 0, stderr: "", timedOut: false });
    await vi.advanceTimersByTimeAsync(1_001);
    expect(fake.killTree).not.toHaveBeenCalled();
  });

  it("kills the tree once, at the deadline, while the root is alive", async () => {
    const run = runBounded("soffice.exe", [], 1_000);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(fake.killTree).toHaveBeenCalledTimes(1);
    lastChild().emit("exit", 1);
    expect(await run).toEqual({ status: null, stderr: "", timedOut: true });
    expect(fake.killTree).toHaveBeenCalledTimes(1);
  });
});

describe("runBounded when the killed child never reports its exit", () => {
  it("answers a timeout a few seconds after the deadline and lets go of stderr", async () => {
    const settled = vi.fn();
    void runBounded("soffice", [], 1_000).then(settled);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(settled).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(3_000);
    expect(settled).toHaveBeenCalledWith({ status: null, stderr: "", timedOut: true });
    expect(lastChild().stderr.destroyed).toBe(true);
  });
});
