// @vitest-environment node
// A hidden feeds refresh runs claude, so its completion hook takes claude's Stop and the teardown —
// never a codex rollout's end.
import { describe, it, expect, vi } from "vitest";

// The real markers append to ~/.mulmoterminal, which a spec must not write.
vi.mock("../../../../server/session/registry.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../../server/session/registry.js")>()),
  backgroundMarkers: { add: vi.fn(), delete: vi.fn() },
}));

const { createFeedsWorker } = await import("../../../../server/backends/feeds/feeds-worker.js");
const { runCompletionHook } = await import("../../../../server/session/activity/completion-hooks.js");

describe("a hidden feeds refresh's completion hook", () => {
  it("hears claude's Stop and not a codex rollout's end", async () => {
    const run = createFeedsWorker({ spawnClaudePty: vi.fn(), retain: vi.fn() });
    const onComplete = vi.fn();
    const result = await run({ message: "refresh", roleId: "", hidden: true, onComplete });
    if (!result.ok) throw new Error("the worker did not start");

    await runCompletionHook(result.chatId, { didError: false }, "codex-rollout");
    expect(onComplete).not.toHaveBeenCalled();
    await runCompletionHook(result.chatId, { didError: false }, "stop-hook");
    expect(onComplete).toHaveBeenCalledWith({ didError: false });
  });
});
