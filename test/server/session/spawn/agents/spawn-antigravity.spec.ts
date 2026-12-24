// @vitest-environment node
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import path from "node:path";
import { createAntigravitySpawner } from "../../../../../server/session/spawn/agents/spawn-antigravity.js";
import { bindAntigravityConversationFromHook } from "../../../../../server/session/spawn/agents/antigravity-hook-binding.js";
import {
  antigravityConfirmedConversations,
  antigravityUncheckedSurvivors,
  claimedAntigravityConversations,
  ptys,
} from "../../../../../server/session/registry.js";
import { atStartupScreen } from "../../../../../server/session/agent-startup.js";
import type { SpawnDeps } from "../../../../../server/session/spawn/spawn-deps.js";
import { cleanupSessionSettings } from "../../../../../server/session/session-settings.js";

vi.mock("../../../../../server/session/pty/pty-spawn.js", () => ({
  ptySpawn: vi.fn((_id: string, _bin: string, args: string[]) => {
    spawnMocks.argv.push(args);
    return {
      term: {
        pid: 1234,
        onData: vi.fn(),
        onExit: vi.fn(),
      },
      tmux: false,
      reattached: flags.reattached,
    };
  }),
  // This spawn really starts agy, so it is the branch that syncs the directory's MCP config (#1443).
  ptyWouldReattach: vi.fn(() => false),
}));

const CAPTURED_ID = "1c0f5b2e-9d84-4f21-a7c3-6b5e8d9a0f14";
const KNOWN_ID = "11723809-6245-4649-a089-d243228ab19b";

// The watcher polls agy's real brain root for half an hour, and `remember` appends to the real
// ~/.mulmoterminal log. Both are stubbed: this file is about what the spawner does with a capture,
// and a unit test must not write a session that never existed into the developer's own state.
const mocks = vi.hoisted(() => ({
  remembered: [] as { sessionId: string; conversationId: string; cwd: string }[],
  known: new Map<string, { conversationId: string; cwd: string }>(),
}));
// The argv each spawn really handed the pty — the only place the seed wiring can be seen end to end.
const spawnMocks = vi.hoisted(() => ({ argv: [] as string[][] }));
// Whether the directory's hooks file carries our hook, and whether the pty was a tmux reattach.
// `onDisk` is the scheduled-run log; `scheduled` is what this process has learned of it, which only a
// read (`readable`, counted in `reads`) adds to — so a test can tell a fresh read from a stale lookup.
const flags = vi.hoisted(() => ({
  hooksReady: false,
  asksTrust: false,
  // The directory has no hooks file until the spawn's own sync writes it.
  installsOnSync: false,
  reattached: false,
  onDisk: new Set<string>(),
  scheduled: new Set<string>(),
  readable: true,
  reads: 0,
}));
type WatchOptions = { isCancelled?: () => boolean; claimed?: ReadonlySet<string> };
const watcher = vi.hoisted(() => vi.fn<(root: string, before: ReadonlySet<string>, opts?: WatchOptions) => Promise<string | null>>());

vi.mock("../../../../../server/agents/antigravity/antigravity-trust.js", () => ({ antigravityMayAskTrust: () => flags.asksTrust }));

// The real readiness rule runs; only the file read under it is faked, so the path the spawner inspects
// and what it hands the rule are both part of what these tests pin.
const inspected = vi.hoisted(() => [] as string[]);
vi.mock("../../../../../server/agents/antigravity/antigravity-config-file.js", async (importOriginal) => {
  // Read at call time: the two modules import each other, so a destructure here sees a partial module.
  const hooks = await import("../../../../../server/agents/antigravity/antigravity-hooks-file.js");
  return {
    ...(await importOriginal<typeof import("../../../../../server/agents/antigravity/antigravity-config-file.js")>()),
    inspectAntigravityConfig: (file: string) => {
      inspected.push(file);
      const entry = flags.hooksReady ? hooks.ourAntigravityHook() : { enabled: true };
      return { [hooks.ANTIGRAVITY_HOOK_NAME]: entry };
    },
  };
});

vi.mock("../../../../../server/agents/antigravity/antigravity-hooks-file.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../../../server/agents/antigravity/antigravity-hooks-file.js")>()),
  syncAntigravityHooks: () => {
    if (flags.installsOnSync) flags.hooksReady = true;
  },
}));

vi.mock("../../../../../server/agents/antigravity/antigravity-session.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../../../server/agents/antigravity/antigravity-session.js")>()),
  watchForAntigravitySession: watcher,
}));

vi.mock("../../../../../server/session/registry.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../../../server/session/registry.js")>()),
  antigravityConversations: mocks.known,
  // The scheduled-run log is read from the real ~/.mulmoterminal otherwise.
  refreshUserScheduledSessionsSync: () => {
    flags.reads += 1;
    if (flags.readable) flags.onDisk.forEach((id) => flags.scheduled.add(id));
    return flags.readable;
  },
  isUserScheduledSession: (id: string) => flags.scheduled.has(id),
  rememberAntigravityConversation: vi.fn((sessionId: string, conversationId: string, cwd: string) => {
    mocks.remembered.push({ sessionId, conversationId, cwd });
  }),
}));

// Our hook is an `sh` line, so readiness is only ever true off Windows; a hooks-ready case pins a
// Unix platform so it means the same on the Windows runner.
let unixPlatform: { mockRestore: () => void } | undefined;
const onUnix = (): void => {
  unixPlatform = vi.spyOn(process, "platform", "get").mockReturnValue("linux");
};
afterEach(() => {
  unixPlatform?.mockRestore();
  unixPlatform = undefined;
});

describe("createAntigravitySpawner", () => {
  const publishActivity = vi.fn();
  const dummyDeps = {
    antigravityBin: "agy",
    antigravityModel: null,
    outputBufferLimit: 10000,
    reap: vi.fn(),
    publishActivity,
  } as unknown as SpawnDeps;

  beforeEach(() => {
    ptys.clear();
    antigravityConfirmedConversations.clear();
    claimedAntigravityConversations.clear();
    flags.hooksReady = false;
    flags.installsOnSync = false;
    flags.reattached = false;
    flags.scheduled.clear();
    flags.onDisk.clear();
    flags.readable = true;
    flags.reads = 0;
    inspected.length = 0;
    antigravityUncheckedSurvivors.clear();
    mocks.known.clear();
    watcher.mockReset();
    watcher.mockResolvedValue(CAPTURED_ID);
    mocks.remembered.length = 0;
    spawnMocks.argv.length = 0;
    publishActivity.mockClear();
  });

  it("spawns an antigravity PTY entry and registers it in ptys registry", () => {
    const { spawnAntigravityPty } = createAntigravitySpawner(dummyDeps);
    const entry = spawnAntigravityPty("session-1", null, null, "/test/dir", { mcpGroups: [] });

    expect(entry.agent).toBe("antigravity");
    expect(entry.cwd).toBe("/test/dir");
    expect(ptys.get("session-1")).toBe(entry);
  });

  // agy asks whether it may trust a directory it does not know, and reports nothing of that.
  it("holds a session started in a directory agy does not trust yet, and no other", () => {
    const { spawnAntigravityPty } = createAntigravitySpawner(dummyDeps);
    const held = [true, false].map((asks) => {
      flags.asksTrust = asks;
      spawnAntigravityPty("session-1", null, null, "/test/dir", { mcpGroups: [] });
      return atStartupScreen("session-1");
    });
    expect(held).toEqual([true, false]);
  });

  // The seed wiring, through the REAL spawner rather than through the argument builder: a test that
  // calls seedPromptArgument itself would still pass if this spawner stopped calling it (#1518).
  //
  // Forced to win32 so the branch under test is the one that cannot work — on this machine's own
  // platform a multi-line seed is passed straight through and there is nothing to see.
  it("hands the pty a single-line seed reference on Windows, never the multi-line seed", () => {
    const platform = vi.spyOn(process, "platform", "get").mockReturnValue("win32");
    try {
      const { spawnAntigravityPty } = createAntigravitySpawner(dummyDeps);
      spawnAntigravityPty("11111111-2222-4333-8444-555555555555", null, null, "/test/dir", {
        mcpGroups: [],
        initialPrompt: 'Use the "x" skill.\n\nand do the thing',
      });
      const args = spawnMocks.argv.at(-1) ?? [];
      expect(args.filter((arg) => /[\0\r\n]/.test(arg))).toEqual([]);
      expect(args.some((arg) => arg.includes("-seed.txt"))).toBe(true);
    } finally {
      platform.mockRestore();
      cleanupSessionSettings("11111111-2222-4333-8444-555555555555");
    }
  });

  // The watcher runs only where hooks do not, so no turn moves the cell's activity: this push is what
  // makes it re-read the badge it was given before agy had a conversation at all.
  it("publishes once the conversation id is captured, so the cell re-reads its model badge", async () => {
    const { spawnAntigravityPty } = createAntigravitySpawner(dummyDeps);
    spawnAntigravityPty("session-2", null, null, "/test/dir", { mcpGroups: [] });
    await vi.waitFor(() => expect(mocks.remembered).toHaveLength(1));

    expect(mocks.remembered[0]).toEqual({ sessionId: "session-2", conversationId: CAPTURED_ID, cwd: "/test/dir" });
    expect(publishActivity).toHaveBeenCalledWith("session-2");
  });

  // A resumed session knows its conversation at spawn, so the seed fetch already reads the right
  // transcript — and the watcher is not run at all, which is what keeps a concurrent conversation
  // from being mis-attributed to it.
  it("does not run the watcher for a resumed conversation", async () => {
    const { spawnAntigravityPty } = createAntigravitySpawner(dummyDeps);
    spawnAntigravityPty("session-3", null, CAPTURED_ID, "/test/dir", { mcpGroups: [] });
    await vi.waitFor(() => expect(mocks.remembered).toHaveLength(1));

    expect(mocks.remembered[0]?.conversationId).toBe(CAPTURED_ID);
    expect(publishActivity).not.toHaveBeenCalled();
  });

  // #4049: agy creates a conversation's directory at the first prompt, so where hooks run the one
  // new directory the watcher sees can be another cell's. The session's own hook names it instead.
  // Readiness is read after the spawn's own sync, so a directory configured for the first time counts.
  it("runs no watcher where the spawn's own sync has just written the hooks", async () => {
    flags.installsOnSync = true;
    onUnix();
    const { spawnAntigravityPty } = createAntigravitySpawner(dummyDeps);
    spawnAntigravityPty("session-26", null, null, "/test/dir", { mcpGroups: [] });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(watcher).not.toHaveBeenCalled();
  });

  it("runs no watcher where the directory's hooks will name the conversation", async () => {
    flags.hooksReady = true;
    onUnix();
    const { spawnAntigravityPty } = createAntigravitySpawner(dummyDeps);
    spawnAntigravityPty("session-4", null, null, "/test/dir", { mcpGroups: [] });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(watcher).not.toHaveBeenCalled();
    expect(mocks.remembered).toEqual([]);
  });

  it("confirms the resumed conversation, so a child agy's hook cannot replace it", () => {
    const { spawnAntigravityPty } = createAntigravitySpawner(dummyDeps);
    spawnAntigravityPty("session-5", null, KNOWN_ID, "/test/dir", { mcpGroups: [] });
    expect(antigravityConfirmedConversations.get("session-5")).toBe(KNOWN_ID);
  });

  it("keeps a reattached session's known conversation, running no watcher and writing nothing", async () => {
    flags.reattached = true;
    mocks.known.set("session-6", { conversationId: KNOWN_ID, cwd: "/project" });
    const { spawnAntigravityPty } = createAntigravitySpawner(dummyDeps);
    spawnAntigravityPty("session-6", null, null, "/default", { mcpGroups: [] });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(watcher).not.toHaveBeenCalled();
    expect(mocks.remembered).toEqual([]);
    expect(antigravityConfirmedConversations.get("session-6")).toBe(KNOWN_ID);
  });

  // A reconnect can reuse the session id for a new pty before the old watcher settles.
  it("drops, and gives back, an answer that arrives after its pty was replaced", async () => {
    const settle: { answer?: (id: string | null) => void } = {};
    watcher.mockImplementationOnce(() => new Promise<string | null>((resolve) => (settle.answer = resolve)));
    const { spawnAntigravityPty } = createAntigravitySpawner(dummyDeps);
    spawnAntigravityPty("session-7", null, null, "/test/dir", { mcpGroups: [] });
    await vi.waitFor(() => expect(watcher).toHaveBeenCalled());
    const cancelled = watcher.mock.calls.at(-1)?.[2]?.isCancelled;
    expect(cancelled?.()).toBe(false);
    ptys.set("session-7", { ...ptys.get("session-7") } as never);
    expect(cancelled?.()).toBe(true);
    claimedAntigravityConversations.add(CAPTURED_ID);
    settle.answer?.(CAPTURED_ID);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(mocks.remembered).toEqual([]);
    expect(claimedAntigravityConversations.has(CAPTURED_ID)).toBe(false);
  });

  it("goes on looking for the conversation of an agent that only lost its terminal here", async () => {
    const { noteClientLost } = await import("../../../../../server/session/agents-at-work.js");
    const { spawnAntigravityPty } = createAntigravitySpawner(dummyDeps);
    spawnAntigravityPty("session-lost", null, null, "/test/dir", { mcpGroups: [] });
    await vi.waitFor(() => expect(watcher).toHaveBeenCalled());
    noteClientLost("session-lost");
    ptys.delete("session-lost");
    expect(watcher.mock.calls.at(-1)?.[2]?.isCancelled?.()).toBe(false);
  });

  // agy re-reads its hooks file every turn, so one repaired after a spawn without it still posts: the
  // session's own hook is then the answer, and the watcher's later find is another cell's (Codex on #4067).
  it("drops the watcher's find once the session's own hook confirmed its conversation, and gives the claim back", async () => {
    const OTHER = "22222222-3333-4444-8555-666666666666";
    const settle: { answer?: (id: string | null) => void } = {};
    watcher.mockImplementationOnce(() => new Promise<string | null>((resolve) => (settle.answer = resolve)));
    const { spawnAntigravityPty } = createAntigravitySpawner(dummyDeps);
    spawnAntigravityPty("session-8", null, null, "/test/dir", { mcpGroups: [] });
    await vi.waitFor(() => expect(watcher).toHaveBeenCalled());
    expect(ptys.get("session-8")?.agent).toBe("antigravity");
    expect(bindAntigravityConversationFromHook("session-8", { conversationId: KNOWN_ID })).toBe(true);
    expect(watcher.mock.calls.at(-1)?.[2]?.isCancelled?.()).toBe(true);
    claimedAntigravityConversations.add(OTHER);
    settle.answer?.(OTHER);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(mocks.remembered).toEqual([{ sessionId: "session-8", conversationId: KNOWN_ID, cwd: "/test/dir" }]);
    expect(claimedAntigravityConversations.has(OTHER)).toBe(false);
    expect(claimedAntigravityConversations.has(KNOWN_ID)).toBe(true);
  });

  it("keeps the claim on a dropped find that another session's hook has confirmed", async () => {
    const settle: { answer?: (id: string | null) => void } = {};
    watcher.mockImplementationOnce(() => new Promise<string | null>((resolve) => (settle.answer = resolve)));
    const { spawnAntigravityPty } = createAntigravitySpawner(dummyDeps);
    spawnAntigravityPty("session-9", null, null, "/test/dir", { mcpGroups: [] });
    await vi.waitFor(() => expect(watcher).toHaveBeenCalled());
    antigravityConfirmedConversations.set("session-9", KNOWN_ID);
    antigravityConfirmedConversations.set("another", CAPTURED_ID);
    claimedAntigravityConversations.add(CAPTURED_ID);
    settle.answer?.(CAPTURED_ID);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(mocks.remembered).toEqual([]);
    expect(claimedAntigravityConversations.has(CAPTURED_ID)).toBe(true);
  });

  // Its seed is not kept past the run, so a directory found by timing could be any chat's.
  it.each([
    ["a scheduled run", true, true],
    ["a session the scheduled-run log could not be read for", false, false],
  ])("starts no watcher for %s", async (_label, readable, scheduled) => {
    flags.readable = readable;
    if (scheduled) flags.onDisk.add("session-10");
    const { spawnAntigravityPty } = createAntigravitySpawner(dummyDeps);
    spawnAntigravityPty("session-10", null, null, "/test/dir", { mcpGroups: [] });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(watcher).not.toHaveBeenCalled();
  });

  it("reads the directory's own hooks file to decide, and starts the watcher where it would be rejected", () => {
    const { spawnAntigravityPty } = createAntigravitySpawner(dummyDeps);
    spawnAntigravityPty("session-11", null, null, "/test/dir", { mcpGroups: [] });
    expect(inspected).toEqual([path.join("/test/dir", ".agents", "hooks.json")]);
    expect(watcher).toHaveBeenCalledTimes(1);
    // The registry's own set, so two watchers never pick the same directory.
    expect(watcher.mock.calls[0]?.[2]?.claimed).toBe(claimedAntigravityConversations);
  });

  // The hook command is an `sh` line, so on Windows the file never makes hooks run, whatever it says.
  it("starts the watcher on Windows even when the hooks file carries our hook", () => {
    flags.hooksReady = true;
    const platform = vi.spyOn(process, "platform", "get").mockReturnValue("win32");
    try {
      const { spawnAntigravityPty } = createAntigravitySpawner(dummyDeps);
      spawnAntigravityPty("session-12", null, null, "/test/dir", { mcpGroups: [] });
      expect(watcher).toHaveBeenCalledTimes(1);
    } finally {
      platform.mockRestore();
    }
  });

  // A survivor of a restart has no completion hook, so only the scheduled-run log on disk can say it is
  // not a scheduled run. It is read once, synchronously, at spawn, and that one answer gates the hooks
  // and the watcher alike, so a hook arriving straight after the spawn is already judged by it.
  it.each([
    ["an unscheduled survivor", true, false, true],
    ["a scheduled survivor", true, true, false],
    ["a survivor whose log could not be read", false, false, false],
  ])("judges %s once, at spawn: readable=%s scheduled=%s binds=%s", (_label, readable, scheduled, binds) => {
    flags.hooksReady = true;
    onUnix();
    flags.reattached = true;
    flags.readable = readable;
    if (scheduled) flags.onDisk.add("session-13");
    const { spawnAntigravityPty } = createAntigravitySpawner(dummyDeps);
    spawnAntigravityPty("session-13", null, null, "/test/dir", { mcpGroups: [] });
    expect(flags.reads).toBe(1);
    expect(antigravityUncheckedSurvivors.has("session-13")).toBe(!binds);
    expect(bindAntigravityConversationFromHook("session-13", { conversationId: KNOWN_ID })).toBe(binds);
  });

  it("starts no watcher for a hook-less survivor it cannot clear, and one for a survivor it can", () => {
    flags.reattached = true;
    flags.readable = false;
    const { spawnAntigravityPty } = createAntigravitySpawner(dummyDeps);
    spawnAntigravityPty("session-14", null, null, "/test/dir", { mcpGroups: [] });
    expect(watcher).not.toHaveBeenCalled();
    expect(antigravityUncheckedSurvivors.has("session-14")).toBe(true);
    expect(flags.reads).toBe(1);
    flags.readable = true;
    spawnAntigravityPty("session-15", null, null, "/test/dir", { mcpGroups: [] });
    expect(watcher).toHaveBeenCalledTimes(1);
    expect(antigravityUncheckedSurvivors.has("session-15")).toBe(false);
  });

  // A mark another server wrote after boot is visible only through the read at spawn.
  it("starts no watcher for a hook-less survivor the log on disk marks", () => {
    flags.reattached = true;
    flags.onDisk.add("session-17");
    const { spawnAntigravityPty } = createAntigravitySpawner(dummyDeps);
    spawnAntigravityPty("session-17", null, null, "/test/dir", { mcpGroups: [] });
    expect(watcher).not.toHaveBeenCalled();
    expect(antigravityUncheckedSurvivors.has("session-17")).toBe(true);
  });

  // A tmux client can die while its pane lives on (the `keep` exit), which drops the pty without a
  // reap; the next reattach decides afresh, and its answer replaces the last one in both directions.
  it("lets a later reattach of the same session clear a hold an earlier one set", () => {
    flags.reattached = true;
    flags.readable = false;
    const { spawnAntigravityPty } = createAntigravitySpawner(dummyDeps);
    spawnAntigravityPty("session-18", null, null, "/test/dir", { mcpGroups: [] });
    expect(antigravityUncheckedSurvivors.has("session-18")).toBe(true);
    ptys.delete("session-18");
    flags.readable = true;
    spawnAntigravityPty("session-18", null, null, "/test/dir", { mcpGroups: [] });
    expect(antigravityUncheckedSurvivors.has("session-18")).toBe(false);
    expect(watcher).toHaveBeenCalledTimes(1);
    expect(bindAntigravityConversationFromHook("session-18", { conversationId: KNOWN_ID })).toBe(true);
  });

  // The predecessor, dropped without a reap, left a live confirmation but no mapping to open.
  it("lets a fresh agy under a reused id bind its own conversation, not its predecessor's", () => {
    antigravityConfirmedConversations.set("session-19", KNOWN_ID);
    const { spawnAntigravityPty } = createAntigravitySpawner(dummyDeps);
    spawnAntigravityPty("session-19", null, null, "/test/dir", { mcpGroups: [] });
    expect(antigravityConfirmedConversations.has("session-19")).toBe(false);
    expect(bindAntigravityConversationFromHook("session-19", { conversationId: CAPTURED_ID })).toBe(true);
    expect(antigravityConfirmedConversations.get("session-19")).toBe(CAPTURED_ID);
    expect(mocks.remembered).toEqual([{ sessionId: "session-19", conversationId: CAPTURED_ID, cwd: "/test/dir" }]);
  });

  // The survivor seen alive at resolution can be gone at the pty's own check: agy is then started on
  // the argv, which names the mapping, so that is what runs and what is confirmed — no timing guess.
  it("confirms a mapped session's conversation even when the pty did not reattach", async () => {
    mocks.known.set("session-22", { conversationId: KNOWN_ID, cwd: "/project" });
    const { spawnAntigravityPty } = createAntigravitySpawner(dummyDeps);
    spawnAntigravityPty("session-22", null, null, "/test/dir", { mcpGroups: [] });
    const args = spawnMocks.argv.at(-1) ?? [];
    expect(args[args.indexOf("--conversation") + 1]).toBe(KNOWN_ID);
    expect(antigravityConfirmedConversations.get("session-22")).toBe(KNOWN_ID);
    expect(claimedAntigravityConversations.has(KNOWN_ID)).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(watcher).not.toHaveBeenCalled();
    expect(mocks.remembered).toEqual([]);
  });

  it("opens and records an explicit resume of a conversation no session maps", () => {
    const { spawnAntigravityPty } = createAntigravitySpawner(dummyDeps);
    spawnAntigravityPty("session-23", null, CAPTURED_ID, "/test/dir", { mcpGroups: [] });
    const args = spawnMocks.argv.at(-1) ?? [];
    expect(args[args.indexOf("--conversation") + 1]).toBe(CAPTURED_ID);
    expect(mocks.remembered).toEqual([{ sessionId: "session-23", conversationId: CAPTURED_ID, cwd: "/test/dir" }]);
    expect(watcher).not.toHaveBeenCalled();
  });

  it("lets an explicit resume win over the session's mapping", () => {
    mocks.known.set("session-24", { conversationId: KNOWN_ID, cwd: "/project" });
    const { spawnAntigravityPty } = createAntigravitySpawner(dummyDeps);
    spawnAntigravityPty("session-24", null, CAPTURED_ID, "/test/dir", { mcpGroups: [] });
    const args = spawnMocks.argv.at(-1) ?? [];
    expect(args[args.indexOf("--conversation") + 1]).toBe(CAPTURED_ID);
    expect(antigravityConfirmedConversations.get("session-24")).toBe(CAPTURED_ID);
    expect(mocks.remembered).toEqual([{ sessionId: "session-24", conversationId: CAPTURED_ID, cwd: "/test/dir" }]);
    expect(watcher).not.toHaveBeenCalled();
    // Claimed as well, so a fallback watcher waiting in another cell cannot take it.
    expect(claimedAntigravityConversations.has(CAPTURED_ID)).toBe(true);
  });

  // tmux can lose the pane between the reattach check and its create-or-attach, and then starts the
  // argv: it must open the conversation a reattach confirms, not a fresh one the lock would refuse.
  it("hands a mapped session's argv its conversation, without recording it as a resume", () => {
    flags.reattached = true;
    mocks.known.set("session-20", { conversationId: KNOWN_ID, cwd: "/project" });
    const { spawnAntigravityPty } = createAntigravitySpawner(dummyDeps);
    spawnAntigravityPty("session-20", null, null, "/test/dir", { mcpGroups: [] });
    const args = spawnMocks.argv.at(-1) ?? [];
    expect(args[args.indexOf("--conversation") + 1]).toBe(KNOWN_ID);
    expect(antigravityConfirmedConversations.get("session-20")).toBe(KNOWN_ID);
    expect(mocks.remembered).toEqual([]);
  });

  it("starts an unmapped session fresh", () => {
    const { spawnAntigravityPty } = createAntigravitySpawner(dummyDeps);
    spawnAntigravityPty("session-21", null, null, "/test/dir", { mcpGroups: [] });
    expect(spawnMocks.argv.at(-1) ?? []).not.toContain("--conversation");
  });

  // Another server sharing this home can record the session's conversation while the watcher waits;
  // read in by a refresh, that mapping stops the watcher rather than being replaced by its guess.
  it("drops the watcher's find once its session has gained a mapping", async () => {
    const settle: { answer?: (id: string | null) => void } = {};
    watcher.mockImplementationOnce(() => new Promise<string | null>((resolve) => (settle.answer = resolve)));
    const { spawnAntigravityPty } = createAntigravitySpawner(dummyDeps);
    spawnAntigravityPty("session-25", null, null, "/test/dir", { mcpGroups: [] });
    expect(watcher.mock.calls[0]?.[2]?.isCancelled?.()).toBe(false);
    mocks.known.set("session-25", { conversationId: KNOWN_ID, cwd: "/test/dir" });
    expect(watcher.mock.calls[0]?.[2]?.isCancelled?.()).toBe(true);
    settle.answer?.(CAPTURED_ID);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(mocks.remembered).toEqual([]);
  });

  it("does not hold a fresh spawn: this process started it, so a scheduled run's hook is registered", () => {
    flags.readable = false;
    const { spawnAntigravityPty } = createAntigravitySpawner(dummyDeps);
    spawnAntigravityPty("session-16", null, null, "/test/dir", { mcpGroups: [] });
    expect(antigravityUncheckedSurvivors.has("session-16")).toBe(false);
  });
});
