// @vitest-environment node
//
// A codex turn's end reaches a registered completion hook, as claude's Stop route does: that is how a
// scheduled codex run records its outcome (#4025). An interrupted turn (`turn_aborted`) is a failure;
// a finished one, error or not, is a success, because codex's `task_complete` carries no error field.
import { describe, it, expect, vi, afterEach } from "vitest";
import { applyBoundary } from "../../../server/session/activity/codex-activity-track.js";
import { registerCompletionHook, unregisterCompletionHook } from "../../../server/session/activity/completion-hooks.js";
import type { CodexTurnBoundary } from "../../../server/agents/codex/codex-activity.js";

const SESSION = "11111111-2222-4333-8444-555555555555";

const deps = () => ({
  setWorking: vi.fn(),
  setWaiting: vi.fn(),
  raiseDialog: vi.fn(),
  setBackground: vi.fn(),
  isActive: () => false,
  publishPromptSubmitted: vi.fn(),
  uiPort: "34567",
  isAlive: () => true,
});

// The hook runs on a promise the boundary does not wait for.
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

async function outcomesAfter(boundaries: readonly CodexTurnBoundary[]): Promise<{ didError: boolean }[]> {
  const hook = vi.fn();
  registerCompletionHook(SESSION, hook);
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
    registerCompletionHook(SESSION, () => {
      throw new Error("recorder failed");
    });
    applyBoundary(SESSION, "completed", deps());
    await settle();
    expect(error).toHaveBeenCalledWith("[completion-hook] recorder failed");
    error.mockRestore();
  });
});
