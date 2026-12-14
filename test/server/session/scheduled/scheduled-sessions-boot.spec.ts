// @vitest-environment node
//
// The production spawn a scheduled chat goes through, with the spawners faked: which agent starts,
// in which directory, with what prompt. The retention registry is replaced so nothing is swept, and
// the session logs' writes are stubbed so nothing lands in the home of whoever runs the suite.
import { describe, it, expect, vi, afterEach } from "vitest";

vi.mock("node:fs", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs")>();
  const promises = {
    ...actual.promises,
    appendFile: vi.fn(async () => undefined),
    mkdir: vi.fn(async () => undefined),
    writeFile: vi.fn(async () => undefined),
  };
  return { ...actual, promises, default: { ...actual, promises } };
});

vi.mock("../../../../server/session/scheduled/scheduled-sessions.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../../../server/session/scheduled/scheduled-sessions.js")>();
  return { ...actual, createScheduledSessionRegistry: () => ({ register: vi.fn(), sweep: async () => {} }) };
});

const { startScheduledSessions } = await import("../../../../server/session/scheduled/scheduled-sessions-boot.js");
const { runCompletionHook, unregisterCompletionHook } = await import("../../../../server/session/activity/completion-hooks.js");
const { codexRunSeed, expectedCodexFirstPrompt } = await import("../../../../server/session/activity/codex-run-ownership.js");
const { CLAUDE_CWD } = await import("../../../../server/config/env.js");

const started: string[] = [];

function boot() {
  const spawners = { reap: vi.fn(), spawnClaudePty: vi.fn(), spawnCodexPty: vi.fn() };
  return { spawners, sessions: startScheduledSessions(spawners) };
}

afterEach(() => started.splice(0).forEach((id) => unregisterCompletionHook(id)));

describe("startScheduledSessions().spawnScheduledChat", () => {
  it("starts codex in the given directory when codex is asked for", () => {
    const { spawners, sessions } = boot();
    const id = sessions.spawnScheduledChat("the prompt", undefined, { cwd: "/work/alpha", agent: "codex" });
    started.push(id);
    expect(spawners.spawnCodexPty).toHaveBeenCalledWith(id, null, null, "/work/alpha", true, { initialPrompt: codexRunSeed("the prompt", id) });
    expect(spawners.spawnClaudePty).not.toHaveBeenCalled();
  });

  it("starts codex where claude cells start when no directory is given", () => {
    const { spawners, sessions } = boot();
    started.push(sessions.spawnScheduledChat("the prompt", undefined, { agent: "codex" }));
    expect(spawners.spawnCodexPty.mock.calls[0]?.[3]).toBe(CLAUDE_CWD);
  });

  it("forgets the codex run's expected prompt once its outcome arrives, and still reports it", async () => {
    const { sessions } = boot();
    const onComplete = vi.fn();
    const id = sessions.spawnScheduledChat("the prompt", onComplete, { agent: "codex" });
    started.push(id);
    expect(expectedCodexFirstPrompt(id)).toBe(codexRunSeed("the prompt", id));
    await runCompletionHook(id, { didError: false });
    expect(expectedCodexFirstPrompt(id)).toBeUndefined();
    expect(onComplete).toHaveBeenCalledWith({ didError: false }, id);
  });

  it("starts claude when no agent is named", () => {
    const { spawners, sessions } = boot();
    const id = sessions.spawnScheduledChat("/news", undefined, { cwd: "/work/alpha" });
    started.push(id);
    expect(spawners.spawnClaudePty).toHaveBeenCalledWith(id, null, null, { initialPrompt: "/news", cwd: "/work/alpha" });
    expect(spawners.spawnCodexPty).not.toHaveBeenCalled();
  });
});
