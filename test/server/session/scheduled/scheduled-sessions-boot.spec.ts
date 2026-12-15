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
  const sync = { appendFileSync: vi.fn(), mkdirSync: vi.fn() };
  return { ...actual, ...sync, promises, default: { ...actual, ...sync, promises } };
});

vi.mock("../../../../server/session/scheduled/scheduled-sessions.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../../../server/session/scheduled/scheduled-sessions.js")>();
  return { ...actual, createScheduledSessionRegistry: () => ({ register: vi.fn(), sweep: async () => {} }) };
});

const { startScheduledSessions } = await import("../../../../server/session/scheduled/scheduled-sessions-boot.js");
const { runCompletionHook, unregisterCompletionHook } = await import("../../../../server/session/activity/completion-hooks.js");
const { scheduledRunSeed } = await import("../../../../server/session/scheduled/scheduled-run-seed.js");
const { CLAUDE_CWD } = await import("../../../../server/config/env.js");
const { ANTIGRAVITY_HOOK_NAME, ourAntigravityHook } = await import("../../../../server/agents/antigravity/antigravity-hooks-file.js");

const started: string[] = [];

const READY_HOOKS = { [ANTIGRAVITY_HOOK_NAME]: ourAntigravityHook() };

const OWN_CONVERSATION = "11723809-6245-4649-a089-d243228ab19b";
const OTHER_CONVERSATION = "22222222-3333-4444-8555-666666666666";

function boot(hooksFile: unknown = READY_HOOKS) {
  // The run's own conversation is the one whose first prompt is what it was started with.
  const firstPrompts = new Map<string, string>();
  const antigravity = {
    registeredGroups: vi.fn(async () => ["render" as const]),
    isDirectory: vi.fn(() => true),
    isTrusted: vi.fn(() => true),
    firstPromptOf: vi.fn(async (id: string) => firstPrompts.get(id) ?? null),
    hooksFileKind: vi.fn(() => "regular" as const),
    syncHooks: vi.fn(),
    readHooks: vi.fn(() => hooksFile),
    platform: "darwin" as const,
  };
  const spawners = { reap: vi.fn(), spawnClaudePty: vi.fn(), spawnCodexPty: vi.fn(), spawnAntigravityPty: vi.fn() };
  spawners.spawnAntigravityPty.mockImplementation((_id: string, _a: null, _b: null, _cwd: string, options: { initialPrompt: string }) => {
    firstPrompts.set(OWN_CONVERSATION, options.initialPrompt);
  });
  return { spawners, antigravity, sessions: startScheduledSessions({ ...spawners, antigravity }) };
}

afterEach(() => started.splice(0).forEach((id) => unregisterCompletionHook(id)));

describe("startScheduledSessions().spawnScheduledChat", () => {
  it("starts codex in the given directory when codex is asked for", async () => {
    const { spawners, sessions } = boot();
    const id = await sessions.spawnScheduledChat("the prompt", undefined, { cwd: "/work/alpha", agent: "codex" });
    started.push(id);
    expect(spawners.spawnCodexPty).toHaveBeenCalledWith(id, null, null, "/work/alpha", true, {
      initialPrompt: scheduledRunSeed("the prompt", id),
      attributeBySeed: true,
      neverAsk: true,
    });
    expect(spawners.spawnClaudePty).not.toHaveBeenCalled();
  });

  it("starts codex where claude cells start when no directory is given", async () => {
    const { spawners, sessions } = boot();
    started.push(await sessions.spawnScheduledChat("the prompt", undefined, { agent: "codex" }));
    expect(spawners.spawnCodexPty.mock.calls[0]?.[3]).toBe(CLAUDE_CWD);
  });

  // From its rollout only: a Stop posted under its id by another agent is not the codex run's end.
  it("reports the codex run's outcome to its recorder from its rollout", async () => {
    const { sessions } = boot();
    const onComplete = vi.fn();
    const id = await sessions.spawnScheduledChat("the prompt", onComplete, { agent: "codex" });
    started.push(id);
    await runCompletionHook(id, { didError: false }, "stop-hook");
    expect(onComplete).not.toHaveBeenCalled();
    await runCompletionHook(id, { didError: false }, "codex-rollout");
    expect(onComplete).toHaveBeenCalledWith({ didError: false }, id);
  });

  it("reports a claude run's outcome from its Stop", async () => {
    const { sessions } = boot();
    const onComplete = vi.fn();
    const id = await sessions.spawnScheduledChat("/news", onComplete);
    started.push(id);
    await runCompletionHook(id, { didError: false }, "codex-rollout");
    expect(onComplete).not.toHaveBeenCalled();
    await runCompletionHook(id, { didError: false }, "stop-hook");
    expect(onComplete).toHaveBeenCalledWith({ didError: false }, id);
  });

  it("starts claude when no agent is named", async () => {
    const { spawners, sessions } = boot();
    const id = await sessions.spawnScheduledChat("/news", undefined, { cwd: "/work/alpha" });
    started.push(id);
    expect(spawners.spawnClaudePty).toHaveBeenCalledWith(id, null, null, { initialPrompt: "/news", cwd: "/work/alpha" });
    expect(spawners.spawnCodexPty).not.toHaveBeenCalled();
  });

  it("starts antigravity in the given directory with its groups, once its hooks file carries our hook", async () => {
    const { spawners, antigravity, sessions } = boot();
    const id = await sessions.spawnScheduledChat("the prompt", undefined, { cwd: "/work/alpha", agent: "antigravity" });
    started.push(id);
    expect(antigravity.readHooks).toHaveBeenCalledWith("/work/alpha");
    expect(spawners.spawnAntigravityPty).toHaveBeenCalledWith(id, null, null, "/work/alpha", {
      mcpGroups: ["render"],
      initialPrompt: scheduledRunSeed("the prompt", id),
    });
    expect(spawners.spawnClaudePty).not.toHaveBeenCalled();
  });

  it("checks and starts antigravity where claude cells start when no directory is given", async () => {
    const { spawners, antigravity, sessions } = boot();
    started.push(await sessions.spawnScheduledChat("the prompt", undefined, { agent: "antigravity" }));
    expect(antigravity.readHooks).toHaveBeenCalledWith(CLAUDE_CWD);
    expect(spawners.spawnAntigravityPty.mock.calls[0]?.[3]).toBe(CLAUDE_CWD);
  });

  it("reports an antigravity run's outcome from agy's own Stop, for the conversation it started, only", async () => {
    const { sessions } = boot();
    const onComplete = vi.fn();
    const id = await sessions.spawnScheduledChat("the prompt", onComplete, { agent: "antigravity" });
    started.push(id);
    await runCompletionHook(id, { didError: false }, "codex-rollout");
    await runCompletionHook(id, { didError: false }, "stop-hook");
    await runCompletionHook(id, { didError: false }, "antigravity-hook", OTHER_CONVERSATION);
    await runCompletionHook(id, { didError: false }, "antigravity-hook");
    expect(onComplete).not.toHaveBeenCalled();
    await runCompletionHook(id, { didError: false }, "antigravity-hook", OWN_CONVERSATION);
    expect(onComplete).toHaveBeenCalledWith({ didError: false }, id);
  });

  it("refuses an antigravity run whose hooks file lacks our hook, starting nothing", async () => {
    const { spawners, sessions } = boot({});
    await expect(sessions.spawnScheduledChat("the prompt", vi.fn(), { cwd: "/work/alpha", agent: "antigravity" })).rejects.toThrow(
      'antigravity run refused in /work/alpha: the hooks file has no current "mulmoterminal" entry',
    );
    expect(spawners.spawnAntigravityPty).not.toHaveBeenCalled();
  });
});
