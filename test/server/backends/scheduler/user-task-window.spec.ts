// @vitest-environment node
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { buildUserTaskDefinitions } from "../../../../server/backends/scheduler/scheduler.js";

// Only the run record is faked; the window claimer is core's own.
const { recordExternalRunMock } = vi.hoisted(() => ({ recordExternalRunMock: vi.fn(async () => {}) }));
vi.mock("@mulmoclaude/core/scheduler", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@mulmoclaude/core/scheduler")>()),
  recordExternalRun: recordExternalRunMock,
}));
const coreScheduler = await vi.importActual<typeof import("@mulmoclaude/core/scheduler")>("@mulmoclaude/core/scheduler");

const SESSION_ID = "11111111-1111-1111-1111-111111111111";
const claimAlways = async () => true;
const tempDirs: string[] = [];
afterEach(() => tempDirs.splice(0).forEach((dir) => rmSync(dir, { recursive: true, force: true })));

// MulmoClaude registers the same tasks.json under the same ids on a shared workspace (#4022): a
// window runs on whichever host claims it first, and on no other.
describe("a user task's window", () => {
  const HOUR_MS = 60 * 60 * 1000;
  const NINE_AM = new Date(Date.UTC(2026, 11, 14, 9, 0));
  const tasks = [{ id: "a", schedule: { type: "interval", intervalMs: HOUR_MS }, prompt: "go" }];

  beforeEach(() => recordExternalRunMock.mockClear());

  it("does not run, or record a run, when the claim is refused", async () => {
    const spawn = vi.fn(() => SESSION_ID);
    const claim = vi.fn(async () => false);
    await buildUserTaskDefinitions(tasks, spawn, claim)[0]?.run({ taskId: "user.a", now: NINE_AM });
    expect(claim).toHaveBeenCalledWith("user.a", tasks[0]?.schedule, NINE_AM);
    expect(spawn).not.toHaveBeenCalled();
    expect(recordExternalRunMock).not.toHaveBeenCalled();
  });

  it("runs once between two hosts claiming in one root, and again in the next window", async () => {
    const root = mkdtempSync(path.join(tmpdir(), "mt-claims-"));
    tempDirs.push(root);
    const hostClaim = () => {
      const claimer = coreScheduler.createWindowClaimer({ info: () => {}, warn: () => {}, error: () => {} });
      return (taskId: string, schedule: Parameters<typeof claimer.claim>[2], now: Date) => claimer.claim(root, taskId, schedule, now);
    };
    const spawn = vi.fn(() => SESSION_ID);
    const [mine] = buildUserTaskDefinitions(tasks, spawn, hostClaim());
    const [theirs] = buildUserTaskDefinitions(tasks, spawn, hostClaim());
    await theirs?.run({ taskId: "user.a", now: NINE_AM });
    await mine?.run({ taskId: "user.a", now: new Date(NINE_AM.getTime() + 1000) });
    expect(spawn).toHaveBeenCalledTimes(1);
    await mine?.run({ taskId: "user.a", now: new Date(NINE_AM.getTime() + HOUR_MS) });
    expect(spawn).toHaveBeenCalledTimes(2);
  });

  it("lets a claim that fails escape, with nothing spawned and nothing recorded", async () => {
    const spawn = vi.fn(() => SESSION_ID);
    const claim = vi.fn(async () => {
      throw new Error("claims unwritable");
    });
    await expect(buildUserTaskDefinitions(tasks, spawn, claim)[0]?.run({ taskId: "user.a", now: NINE_AM })).rejects.toThrow("claims unwritable");
    expect(spawn).not.toHaveBeenCalled();
    expect(recordExternalRunMock).not.toHaveBeenCalled();
  });

  // MulmoClaude edits a task in place and claims with the live entry, so this host's boot-time copy
  // must not take the window and run the old prompt.
  it("runs the prompt the file holds now, not the one read at registration", async () => {
    let onDisk: unknown[] = tasks;
    const spawn = vi.fn<(message: string) => string>(() => SESSION_ID);
    const [definition] = buildUserTaskDefinitions(tasks, spawn, claimAlways, () => onDisk);
    onDisk = [{ ...tasks[0], prompt: "the new prompt" }];
    await definition?.run({ taskId: "user.a", now: NINE_AM });
    expect(spawn.mock.calls[0]?.[0]).toBe("the new prompt");
  });

  it.each([
    ["removed", []],
    ["disabled", [{ ...tasks[0], enabled: false }]],
    ["rescheduled", [{ ...tasks[0], schedule: { type: "daily", time: "09:00" } }]],
  ])("neither claims nor runs a task %s since registration", async (_change, onDisk: unknown[]) => {
    const spawn = vi.fn(() => SESSION_ID);
    const claim = vi.fn(async () => true);
    await buildUserTaskDefinitions(tasks, spawn, claim, () => onDisk)[0]?.run({ taskId: "user.a", now: NINE_AM });
    expect(claim).not.toHaveBeenCalled();
    expect(spawn).not.toHaveBeenCalled();
  });
});
