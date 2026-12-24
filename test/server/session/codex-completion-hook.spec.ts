// @vitest-environment node
//
// A codex turn's end reaches a registered completion hook, as claude's Stop route does: that is how a
// scheduled codex run records its outcome (#4025). An interrupted turn (`turn_aborted`) is a failure;
// a finished one, error or not, is a success, because codex's `task_complete` carries no error field.
import { describe, it, expect, vi, afterEach, onTestFinished } from "vitest";
import { appendFileSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { CODEX_ACTIVITY_POLL_MS } from "../../../server/session/activity/codex-activity-watch.js";
import { applyBoundary, trackCodexActivity } from "../../../server/session/activity/codex-activity-track.js";
import { registerCompletionHook, unregisterCompletionHook } from "../../../server/session/activity/completion-hooks.js";
import { notifyTaskFinished } from "../../../server/session/activity/task-push.js";
import { activity } from "../../../server/session/registry.js";
import { noteRestoredWorking, noteTurnHeard } from "../../../server/session/activity/restored-working.js";
import type { CodexTurnBoundary } from "../../../server/agents/codex/codex-activity.js";

vi.mock("../../../server/session/activity/task-push.js", () => ({ notifyTaskFinished: vi.fn(async () => undefined) }));

const SESSION = "11111111-2222-4333-8444-555555555555";
// Past the tail's first poll, which comes one CODEX_ACTIVITY_POLL_MS after it starts.
const START = Date.parse("2026-01-01T00:00:00.000Z");
const TAIL_WAIT_MS = CODEX_ACTIVITY_POLL_MS * 2;

const deps = () => ({
  setWorking: vi.fn(),
  setWaiting: vi.fn(),
  raiseDialog: vi.fn(),
  setBackground: vi.fn(),
  isActive: () => false,
  publishPromptSubmitted: vi.fn(),
  uiPort: "34567",
  isAlive: () => true,
  hooksComeHere: () => true,
});

// The hook runs on a promise the boundary does not wait for.
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

async function outcomesAfter(boundaries: readonly CodexTurnBoundary[]): Promise<{ didError: boolean }[]> {
  const hook = vi.fn();
  registerCompletionHook(SESSION, hook, "codex-rollout");
  boundaries.forEach((boundary) => applyBoundary(SESSION, boundary, deps()));
  await settle();
  return hook.mock.calls.map(([outcome]) => outcome);
}

afterEach(() => unregisterCompletionHook(SESSION));

describe("a codex turn end fires the session's completion hook", () => {
  it("reports a finished turn as success", async () => {
    expect(await outcomesAfter(["started", "completed"])).toEqual([{ didError: false }]);
  });

  it("reports an interrupted turn as failure", async () => {
    expect(await outcomesAfter(["started", "aborted"])).toEqual([{ didError: true }]);
  });

  it("does not fire when a turn only starts", async () => {
    expect(await outcomesAfter(["started"])).toEqual([]);
  });

  // One-shot: the first turn's end is the run's outcome, and a later turn in the same chat is not.
  it("fires once, for the first turn that ends", async () => {
    expect(await outcomesAfter(["started", "completed", "started", "aborted"])).toEqual([{ didError: false }]);
  });

  it("does nothing for a session with no hook", () => {
    expect(() => applyBoundary(SESSION, "completed", deps())).not.toThrow();
  });

  it("logs a hook that throws instead of letting it escape the tail", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    registerCompletionHook(
      SESSION,
      () => {
        throw new Error("recorder failed");
      },
      "codex-rollout",
    );
    applyBoundary(SESSION, "completed", deps());
    await settle();
    expect(error).toHaveBeenCalledWith("[completion-hook] recorder failed");
    error.mockRestore();
  });

  // Through the real tail, as a scheduled run reaches it: a fresh rollout is read from its start, so a
  // turn that already ended in it is the run's outcome; one tailed from the end announces nothing.
  it("reaches the hook from a rollout the tail reads", async () => {
    let alive = true;
    const dir = mkdtempSync(path.join(tmpdir(), "mt-rollout-"));
    onTestFinished(() => {
      alive = false;
      rmSync(dir, { recursive: true, force: true });
    });
    const file = path.join(dir, "rollout.jsonl");
    const event = (type: string) => JSON.stringify({ type: "event_msg", payload: { type, turn_id: "t1" } });
    writeFileSync(file, `${event("task_started")}\n${event("task_complete")}\n`);
    const fresh = vi.fn();
    registerCompletionHook(SESSION, fresh, "codex-rollout");
    trackCodexActivity(SESSION, file, { startAtEnd: false }, { ...deps(), isAlive: () => alive });
    await vi.waitFor(() => expect(fresh).toHaveBeenCalledWith({ didError: false }), { timeout: TAIL_WAIT_MS });
    const history = vi.fn();
    registerCompletionHook(SESSION, history, "codex-rollout");
    trackCodexActivity(SESSION, file, { startAtEnd: true }, { ...deps(), isAlive: () => alive });
    await new Promise((resolve) => setTimeout(resolve, TAIL_WAIT_MS));
    alive = false;
    expect(history).not.toHaveBeenCalled();
  });

  it.each([
    ["task_complete", "turn_aborted", { didError: true }],
    ["turn_aborted", "task_complete", { didError: false }],
  ])("is told of the turn after the restart alone, and so is the phone, where one ended by %s before it", async (skipped, live, outcome) => {
    let alive = true;
    const dir = mkdtempSync(path.join(tmpdir(), "mt-rollout-"));
    onTestFinished(() => {
      alive = false;
      noteTurnHeard(SESSION);
      activity.delete(SESSION);
      rmSync(dir, { recursive: true, force: true });
    });
    const file = path.join(dir, "rollout.jsonl");
    const event = (type: string, second: number) =>
      `${JSON.stringify({ timestamp: new Date(START + second * 1000).toISOString(), type: "event_msg", payload: { type, turn_id: "t1" } })}\n`;
    writeFileSync(file, `${event("task_started", 1)}${event(skipped, 3)}`);
    noteRestoredWorking([{ id: SESSION, working: true, at: START + 1000 }]);
    activity.set(SESSION, { working: true });
    const hook = vi.fn();
    vi.mocked(notifyTaskFinished).mockClear();
    registerCompletionHook(SESSION, hook, "codex-rollout");
    const flags = { ...deps(), isAlive: () => alive };
    trackCodexActivity(SESSION, file, { startAtEnd: true, restoreOpenTurn: true }, flags);
    await vi.waitFor(() => expect(flags.setWorking).toHaveBeenCalledWith(SESSION, false, "EndedWhileDown"), { timeout: TAIL_WAIT_MS });
    await settle();
    expect(hook).not.toHaveBeenCalled();
    expect(notifyTaskFinished).not.toHaveBeenCalled();
    appendFileSync(file, `${event("task_started", 5)}${event(live, 7)}`);
    await vi.waitFor(() => expect(hook.mock.calls).toEqual([[outcome]]), { timeout: TAIL_WAIT_MS });
    expect(vi.mocked(notifyTaskFinished).mock.calls.map(([id, kind]) => [id, kind])).toEqual([[SESSION, "finished"]]);
  });
});
