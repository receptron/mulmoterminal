// @vitest-environment node
import { describe, it, expect, vi, afterEach } from "vitest";
import {
  hookTurnEndSource,
  registerClaudeCompletionHook,
  registerCompletionHook,
  retireRolloutHook,
  runCompletionHook,
  settleOnNewProcess,
  unregisterCompletionHook,
} from "../../../../server/session/activity/completion-hooks.js";

const A = "3f2504e0-4f89-41d3-9a0c-0305e82c3301";
const B = "7c9e6679-7425-40de-944b-e07fc1f90ae7";

// The registry is module state shared across tests, so every id used here is dropped again.
afterEach(() => {
  unregisterCompletionHook(A);
  unregisterCompletionHook(B);
});

describe("runCompletionHook", () => {
  it("runs the registered hook with the outcome", async () => {
    const hook = vi.fn();
    registerCompletionHook(A, hook, "stop-hook");
    await runCompletionHook(A, { didError: false }, "stop-hook");
    expect(hook).toHaveBeenCalledWith({ didError: false });
  });

  // ONE-SHOT is the contract the whole design rests on: the success and failure call sites
  // both fire unconditionally, and it is the drop-after-run that makes the FIRST answer win.
  it("runs a hook only once, however many times it is fired", async () => {
    const hook = vi.fn();
    registerCompletionHook(A, hook, "stop-hook");
    await runCompletionHook(A, { didError: false }, "stop-hook");
    await runCompletionHook(A, { didError: true }, "teardown");
    expect(hook).toHaveBeenCalledTimes(1);
  });

  // A Stop whose recording is still awaited has already claimed the hook, so a teardown that
  // arrives meanwhile is not taken as a second answer.
  it("runs a hook once when the teardown arrives while a turn end is still being recorded", async () => {
    let finish = (): void => {};
    const hook = vi.fn(() => new Promise<void>((resolve) => (finish = resolve)));
    registerCompletionHook(A, hook, "stop-hook");
    const stop = runCompletionHook(A, { didError: false }, "stop-hook");
    await runCompletionHook(A, { didError: true }, "teardown");
    finish();
    await stop;
    expect(hook).toHaveBeenCalledExactlyOnceWith({ didError: false });
  });

  // The rule that keeps a successful refresh from being reported as failed: a finished turn
  // (Stop) reports success, and the teardown of that same session comes along afterwards.
  it("does not let the reap's failure overwrite a finished turn's success", async () => {
    const outcomes: boolean[] = [];
    registerCompletionHook(A, ({ didError }) => void outcomes.push(didError), "stop-hook");
    await runCompletionHook(A, { didError: false }, "stop-hook"); // Stop
    await runCompletionHook(A, { didError: true }, "teardown"); // reap, later
    expect(outcomes).toEqual([false]);
  });

  // The other order is the failure path: nothing reported success, so teardown gets to.
  it("reports failure when teardown is the first thing to fire", async () => {
    const outcomes: boolean[] = [];
    registerCompletionHook(A, ({ didError }) => void outcomes.push(didError), "stop-hook");
    await runCompletionHook(A, { didError: true }, "teardown"); // reaped without ever reaching Stop
    expect(outcomes).toEqual([true]);
  });

  it("is a no-op for a session with no hook", async () => {
    await expect(runCompletionHook(B, { didError: true }, "teardown")).resolves.toBeUndefined();
  });

  it("keeps each session's hook to itself", async () => {
    const first = vi.fn();
    const second = vi.fn();
    registerCompletionHook(A, first, "stop-hook");
    registerCompletionHook(B, second, "stop-hook");
    await runCompletionHook(A, { didError: false }, "stop-hook");
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).not.toHaveBeenCalled();
  });

  it("lets the last registration for an id win", async () => {
    const replaced = vi.fn();
    const winner = vi.fn();
    registerCompletionHook(A, replaced, "stop-hook");
    registerCompletionHook(A, winner, "stop-hook");
    await runCompletionHook(A, { didError: false }, "stop-hook");
    expect(replaced).not.toHaveBeenCalled();
    expect(winner).toHaveBeenCalledTimes(1);
  });

  it("does not fire after unregister", async () => {
    const hook = vi.fn();
    registerCompletionHook(A, hook, "stop-hook");
    unregisterCompletionHook(A);
    await runCompletionHook(A, { didError: false }, "stop-hook");
    expect(hook).not.toHaveBeenCalled();
  });

  // The id selects which stored closure gets called, so a malformed one must never reach the
  // map — on either side of the seam.
  it("ignores ids that are not canonical session ids", async () => {
    const hook = vi.fn();
    registerCompletionHook("../../etc/passwd", hook, "stop-hook");
    await runCompletionHook("../../etc/passwd", { didError: true }, "teardown");
    expect(hook).not.toHaveBeenCalled();
  });

  it("rejects rather than swallowing a throwing hook, and still drops it", async () => {
    registerCompletionHook(
      A,
      () => {
        throw new Error("boom");
      },
      "stop-hook",
    );
    await expect(runCompletionHook(A, { didError: false }, "stop-hook")).rejects.toThrow("boom");
    // Dropped before the call, so a thrower cannot be re-run by the next fire.
    await expect(runCompletionHook(A, { didError: true }, "teardown")).resolves.toBeUndefined();
  });

  it("awaits an async hook before resolving", async () => {
    let settled = false;
    registerCompletionHook(
      A,
      async () => {
        await Promise.resolve();
        settled = true;
      },
      "stop-hook",
    );
    await runCompletionHook(A, { didError: false }, "stop-hook");
    expect(settled).toBe(true);
  });

  it("ignores a turn end from a source the hook is not bound to, and still hears its teardown", async () => {
    const outcomes: boolean[] = [];
    registerCompletionHook(A, ({ didError }) => void outcomes.push(didError), "codex-rollout");
    await runCompletionHook(A, { didError: false }, "stop-hook");
    await runCompletionHook(A, { didError: true }, "teardown");
    expect(outcomes).toEqual([true]);
  });

  // Feeds, plugin background chats and blueprint steps all run claude and register through this.
  it("binds a claude hook to the Stop hook", async () => {
    const outcomes: boolean[] = [];
    registerClaudeCompletionHook(A, ({ didError }) => void outcomes.push(didError));
    await runCompletionHook(A, { didError: false }, "codex-rollout");
    expect(outcomes).toEqual([]);
    await runCompletionHook(A, { didError: false }, "stop-hook");
    expect(outcomes).toEqual([false]);
  });

  // A hook bound to the codex rollout is retired when the client tailing that rollout is lost: it
  // takes no turn end after that, only the session's teardown.
  it("retires only a rollout-bound hook when its client is lost, leaving it the teardown", async () => {
    const rollout = vi.fn();
    registerCompletionHook(A, rollout, "codex-rollout");
    retireRolloutHook(A);
    await runCompletionHook(A, { didError: false }, "codex-rollout");
    await runCompletionHook(A, { didError: false }, "stop-hook");
    expect(rollout).not.toHaveBeenCalled();
    await runCompletionHook(A, { didError: true }, "teardown");
    expect(rollout).toHaveBeenCalledExactlyOnceWith({ didError: true });
    const agy = vi.fn();
    registerCompletionHook(A, agy, "antigravity-hook");
    retireRolloutHook(A);
    await runCompletionHook(A, { didError: false }, "antigravity-hook");
    expect(agy).toHaveBeenCalledWith({ didError: false });
    const stop = vi.fn();
    registerCompletionHook(A, stop, "stop-hook");
    retireRolloutHook(A);
    await runCompletionHook(A, { didError: false }, "stop-hook");
    expect(stop).toHaveBeenCalledWith({ didError: false });
  });
});

describe("a hook that asks whether a turn end is its own", () => {
  const ownsOnly = (mine: string) => vi.fn((turnPrompt: string | undefined) => turnPrompt === mine);

  it("takes only the end it owns, asking with the prompt that turn answered", async () => {
    const hook = vi.fn();
    const owns = ownsOnly("the seed");
    registerCompletionHook(A, hook, "antigravity-hook", owns);
    await runCompletionHook(A, { didError: false }, "antigravity-hook", "a nested agy's prompt");
    await runCompletionHook(A, { didError: false }, "antigravity-hook", undefined);
    expect(hook).not.toHaveBeenCalled();
    await runCompletionHook(A, { didError: false }, "antigravity-hook", "the seed");
    expect(owns.mock.calls.map(([turnPrompt]) => turnPrompt)).toEqual(["a nested agy's prompt", undefined, "the seed"]);
    expect(hook).toHaveBeenCalledWith({ didError: false });
  });

  it("hears the teardown without asking", async () => {
    const hook = vi.fn();
    const owns = ownsOnly("the seed");
    registerCompletionHook(A, hook, "antigravity-hook", owns);
    await runCompletionHook(A, { didError: true }, "teardown");
    expect(owns).not.toHaveBeenCalled();
    expect(hook).toHaveBeenCalledWith({ didError: true });
  });
});

describe("hookTurnEndSource", () => {
  it("answers antigravity's own source for agy, and the Stop source for every other agent", () => {
    expect(hookTurnEndSource("antigravity")).toBe("antigravity-hook");
    ["", "claude", "cursor", "copilot", "codex", "__proto__"].forEach((agent) => expect(hookTurnEndSource(agent)).toBe("stop-hook"));
  });
});

// A new process under the id: a hook that ends with its process is filed as failed (#4057).
describe("settleOnNewProcess", () => {
  it("files a hook that ends with its process as failed", async () => {
    const hook = vi.fn();
    registerCompletionHook(A, hook, "stop-hook", undefined, { endsWithProcess: true });
    await settleOnNewProcess(A);
    expect(hook).toHaveBeenCalledWith({ didError: true });
  });

  // Dropped before the first await, so the newcomer's Stop, arriving meanwhile, finds nothing.
  it("drops the hook before the outcome is reported", async () => {
    let release: () => void = () => {};
    const hook = vi.fn(() => new Promise<void>((resolve) => (release = resolve)));
    registerCompletionHook(A, hook, "stop-hook", undefined, { endsWithProcess: true });
    const settling = settleOnNewProcess(A);
    await runCompletionHook(A, { didError: false }, "stop-hook");
    release();
    await settling;
    expect(hook.mock.calls).toEqual([[{ didError: true }]]);
  });

  it("leaves a hook that does not end with its process", async () => {
    const hook = vi.fn();
    registerClaudeCompletionHook(A, hook);
    await settleOnNewProcess(A);
    expect(hook).not.toHaveBeenCalled();
  });

  it("does nothing for an id with no hook", async () => {
    await expect(settleOnNewProcess(B)).resolves.toBeUndefined();
  });
});
