// @vitest-environment node
// The three ways spawnCodexPty can meet a rollout, pinned together because the branch between
// them is what #1536 was: a tmux attach after a server restart took the FRESH branch, whose
// watcher waits for a rollout file to APPEAR — and the surviving session's file already existed,
// so nothing ever tailed it and the cell's working/waiting flags stayed dead until a cold
// restart. Claude survives the same restart via its HTTP hooks; codex has only this tail.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createCodexSpawner } from "../../../../../server/session/spawn/agents/spawn-codex.js";
import { codexRolloutsOfOthers, noteOwnCodexRollout } from "../../../../../server/session/codex-rollout-claims.js";
import { claimedCodexRollouts, ptys } from "../../../../../server/session/registry.js";
import type { SpawnDeps } from "../../../../../server/session/spawn/spawn-deps.js";
import { codexPermissionHookOverride } from "../../../../../server/agents/codex/codex-hook.js";
import { CODEX_NETWORK_ACCESS, CODEX_NEVER_ASK, codexWritableRoots } from "../../../../../server/agents/codex/codex-args.js";

const SID = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeee01";
const ROLLOUT_ID = "11111111-2222-4333-8444-555555555555";
const OPEN_ID = "66666666-7777-4888-8999-000000000000";
const OPEN_ROLLOUT = `/codex-root/2026/11/05/rollout-2026-11-05T22-40-08-${OPEN_ID}.jsonl`;
const settle = () => new Promise<void>((resolve) => setImmediate(resolve));

const mocks = vi.hoisted(() => ({
  // What ptySpawn reports back — the reattached flag IS the case under test.
  reattached: false,
  argv: [] as string[][],
  envs: [] as Record<string, string>[],
  // The pty's output listeners and what was typed into it, for the seed-prompt case.
  onData: [] as ((data: string) => void)[],
  writes: [] as string[],
  tracked: [] as { sessionId: string; file: string; mode: unknown }[],
  remembered: [] as { sessionId: string; conversationId: string; cwd: string }[],
  hooksComeHere: [] as (() => boolean)[],
  noteReport: [] as (((sessionId: string) => void) | undefined)[],
  startedHere: vi.fn<(id: string) => boolean>(),
  watcherRuns: 0,
  watcherCancelled: null as (() => boolean) | null,
  // The hydrated session -> rollout mapping, as the WS route's awaited hydration leaves it.
  rollouts: new Map<string, { sessionId: string; conversationId: string; cwd: string; startedAt: number }>(),
  // What the reattach probe finds open in the survivor's process tree (#3283), and how it answers.
  openRollout: null as string | null,
  // The rollouts that existed when the spawn took its snapshot.
  before: [] as string[],
  probe: null as (() => Promise<string | null>) | null,
  // What the appear-watcher finds; by default it never finds anything.
  found: null as { id: string; file: string } | null,
  // Sessions on the user-scheduled log.
  scheduled: new Set<string>(),
  appended: [] as string[],
  logRead: Promise.resolve(),
  logReadable: true,
}));

// The sandbox grants a spawn records go to a log under MULMOTERMINAL_HOME; keep that off the real one.
vi.mock("../../../../../server/config/env.js", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  MULMOTERMINAL_HOME: (await import("node:fs")).mkdtempSync((await import("node:path")).join((await import("node:os")).tmpdir(), "mt-spawn-codex-")),
}));

vi.mock("../../../../../server/session/pty/pty-spawn.js", () => ({
  ptySpawn: vi.fn((_id: string, _bin: string, args: string[], _cwd: string, _persistent: boolean, options?: { env?: Record<string, string> }) => {
    mocks.argv.push(args);
    mocks.envs.push(options?.env ?? {});
    const onData = (handler: (data: string) => void) => {
      mocks.onData.push(handler);
      return { dispose: () => {} };
    };
    const write = (data: string) => {
      mocks.writes.push(data);
    };
    return { term: { pid: 1234, onData, onExit: vi.fn(), write }, tmux: true, reattached: mocks.reattached };
  }),
  ptyWouldReattach: vi.fn(() => mocks.reattached),
}));

// The watcher polls codex's real sessions root for the session's lifetime, and `remember`
// appends to the real ~/.mulmoterminal log. Both are stubbed: this file is about which branch
// the spawner takes, and a unit test must not write a session that never existed into the
// developer's own state.
vi.mock("../../../../../server/agents/codex/codex-session.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../../../server/agents/codex/codex-session.js")>()),
  codexSessionsRoot: () => "/codex-root",
  snapshotSessions: () => new Set<string>(mocks.before),
  watchForCodexSession: vi.fn((_root: string, _before: Set<string>, opts: { isCancelled?: () => boolean }) => {
    mocks.watcherRuns += 1;
    mocks.watcherCancelled = opts.isCancelled ?? null;
    // Unresolved unless a test hands it a rollout — the fresh branch is asserted by the call alone.
    return mocks.found === null ? new Promise(() => {}) : Promise.resolve(mocks.found);
  }),
  readSessionMeta: vi.fn(async (file: string) => ({ id: file === OPEN_ROLLOUT ? OPEN_ID : ROLLOUT_ID, cwd: "/w" })),
}));

vi.mock("../../../../../server/session/spawn/agents/codex-open-rollout-recovery.js", () => ({
  findOpenCodexRollout: vi.fn(() => (mocks.probe ? mocks.probe() : Promise.resolve(mocks.openRollout))),
}));

const isWrittenByAnother = vi.hoisted(() => vi.fn(async () => true));
const tellsOwnRollout = vi.hoisted(() => vi.fn(() => false));
vi.mock("../../../../../server/session/spawn/agents/codex-rollout-writer.js", () => ({ isWrittenByAnother, tellsOwnRollout }));

vi.mock("../../../../../server/agents/codex/codex-sessions.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../../../server/agents/codex/codex-sessions.js")>()),
  codexRolloutPath: (_root: string, id: string) => `/codex-root/rollout-${id}.jsonl`,
}));

vi.mock("../../../../../server/session/activity/codex-activity-track.js", () => ({
  trackCodexActivity: vi.fn(
    (sessionId: string, file: string, mode: unknown, deps: { hooksComeHere: () => boolean; noteReport?: (sessionId: string) => void }) => {
      mocks.noteReport.push(deps.noteReport);
      mocks.hooksComeHere.push(deps.hooksComeHere);
      mocks.tracked.push({ sessionId, file, mode });
    },
  ),
}));

vi.mock("../../../../../server/infra/process/tmux.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../../../server/infra/process/tmux.js")>()),
  tmuxStartedHere: mocks.startedHere,
}));

vi.mock("../../../../../server/session/registry.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../../../server/session/registry.js")>()),
  codexRollouts: mocks.rollouts,
  rememberCodexRollout: vi.fn((sessionId: string, conversationId: string, cwd: string) => {
    mocks.remembered.push({ sessionId, conversationId, cwd });
  }),
  claimFullGuiMcp: vi.fn(() => false), // persists a claim log on the real disk
  isUserScheduledSession: (id: string) => mocks.scheduled.has(id),
  // What another server appended to the log since this one booted.
  // Applied only after the read resolves, so a caller that did not wait for it would not see them.
  refreshUserScheduledSessions: async () => {
    await mocks.logRead;
    mocks.appended.forEach((id) => mocks.scheduled.add(id));
    return mocks.logReadable;
  },
}));

describe("createCodexSpawner", () => {
  const dummyDeps = {
    codexBin: "codex",
    codexModel: null,
    outputBufferLimit: 10000,
    uiPort: "3000",
    reap: vi.fn(),
    setWorking: vi.fn(),
    setWaiting: vi.fn(),
    noteReport: vi.fn(),
  } as unknown as SpawnDeps;
  const spawn = () => createCodexSpawner(dummyDeps).spawnCodexPty;

  beforeEach(() => {
    ptys.clear();
    mocks.reattached = false;
    mocks.argv.length = 0;
    mocks.envs.length = 0;
    mocks.onData.length = 0;
    mocks.writes.length = 0;
    mocks.tracked.length = 0;
    mocks.remembered.length = 0;
    mocks.watcherRuns = 0;
    mocks.watcherCancelled = null;
    mocks.rollouts.clear();
    mocks.openRollout = null;
    mocks.probe = null;
    mocks.before = [];
    mocks.found = null;
    mocks.scheduled.clear();
    mocks.appended.length = 0;
    mocks.logRead = Promise.resolve();
    mocks.logReadable = true;
    claimedCodexRollouts.clear();
  });

  // The watch has no deadline, so it must end with ITS pty: a respawn under the same id is a
  // different session, and a watcher that only asked whether the id exists would outlive it.
  it("ends a fresh session's watch when its pty is replaced under the same id", () => {
    const entry = spawn()(SID, null, null, "/w", false);
    expect(mocks.watcherCancelled?.()).toBe(false);
    ptys.set(SID, { ...entry });
    expect(mocks.watcherCancelled?.()).toBe(true);
    ptys.delete(SID);
    expect(mocks.watcherCancelled?.()).toBe(true);
  });

  it("watches for a fresh session's rollout to appear, and tails nothing yet", () => {
    spawn()(SID, null, null, "/w", false);
    expect(mocks.watcherRuns).toBe(1);
    expect(mocks.tracked).toEqual([]);
    expect(ptys.get(SID)?.agent).toBe("codex");
  });

  it("has the watch ask who writes a rollout, for this session and its own terminal", async () => {
    const { watchForCodexSession } = await import("../../../../../server/agents/codex/codex-session.js");
    const entry = spawn()(SID, null, null, "/w", false);
    expect(await vi.mocked(watchForCodexSession).mock.calls.at(-1)?.[2]?.isAnothers?.(OPEN_ROLLOUT)).toBe(true);
    expect(isWrittenByAnother).toHaveBeenLastCalledWith(SID, entry, OPEN_ROLLOUT);
  });

  it("has the watch note this session's own rollout only where the answers can tell it", async () => {
    const { watchForCodexSession } = await import("../../../../../server/agents/codex/codex-session.js");
    const noteOwn = () => vi.mocked(watchForCodexSession).mock.calls.at(-1)?.[2]?.noteOwn;
    spawn()(SID, null, null, "/w", false);
    expect(noteOwn()).toBeUndefined();
    tellsOwnRollout.mockReturnValueOnce(true);
    spawn()(SID, null, null, "/w", false);
    claimedCodexRollouts.add("/codex-root/own.jsonl");
    noteOwn()?.("/codex-root/own.jsonl");
    expect([codexRolloutsOfOthers(SID).size, codexRolloutsOfOthers("other").size]).toEqual([0, 1]);
  });

  // #3464: a cold resume reconnects with nothing but the session id, so the grants a server-started
  // codex was spawned with have to come back from the record, or it loses gh, commits and never-ask.
  it("brings a session's sandbox grants back on a cold resume that asks for none", () => {
    const granted = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeee02";
    const roots = ["/clone/.git/worktrees/w", "/clone/.git/objects"];
    spawn()(granted, null, null, "/w", false, { networkAccess: true, neverAsk: true, writableRoots: roots });
    spawn()(granted, null, ROLLOUT_ID, "/w", false);
    const resumed = mocks.argv.at(-1) ?? [];
    expect(resumed).toContain(CODEX_NETWORK_ACCESS);
    expect(resumed).toContain(CODEX_NEVER_ASK);
    expect(resumed).toContain(codexWritableRoots(roots));
    expect(resumed.slice(-2)).toEqual(["resume", ROLLOUT_ID]);
  });

  // A user's own codex cell, and a conversation reopened under its rollout id, keep the user's sandbox.
  it("grants nothing to a session that was never spawned with grants", () => {
    spawn()(SID, null, ROLLOUT_ID, "/w", false);
    spawn()(ROLLOUT_ID, null, ROLLOUT_ID, "/w", false);
    for (const argv of mocks.argv) {
      expect(argv.join(" ")).not.toMatch(/network_access|approval_policy|writable_roots/);
    }
  });

  it("tails a resumed rollout from the end, records the mapping, and runs no watcher", () => {
    spawn()(SID, null, ROLLOUT_ID, "/w", false);
    // No restoreOpenTurn: the resumed process is NEW, so a turn the old rollout left open is
    // one the OLD process died inside — the resumed session is idle.
    expect(mocks.tracked).toEqual([{ sessionId: SID, file: `/codex-root/rollout-${ROLLOUT_ID}.jsonl`, mode: { startAtEnd: true } }]);
    expect(mocks.remembered).toEqual([{ sessionId: SID, conversationId: ROLLOUT_ID, cwd: "/w" }]);
    expect(mocks.watcherRuns).toBe(0);
    expect(mocks.argv.at(-1)).toContain(ROLLOUT_ID);
  });

  // The #1536 case: a tmux attach after a server restart. The resume id is rightly withheld (a
  // `codex resume` would start a second process beside the surviving one), so activity has to be
  // re-armed from the hydrated mapping — from the END, or days-old turns would flag the cell.
  it.each([true, false])("asks tmux whether that session's approvals come to this server: %s", (here) => {
    mocks.reattached = true;
    mocks.rollouts.set(SID, { sessionId: SID, conversationId: ROLLOUT_ID, cwd: "/w", startedAt: 1 });
    mocks.startedHere.mockReturnValue(here);
    spawn()(SID, null, null, "/w", false);
    expect(mocks.hooksComeHere.at(-1)?.()).toBe(here);
    expect(mocks.startedHere).toHaveBeenLastCalledWith(SID);
  });

  it("hands the tail what a growing rollout is reported to", () => {
    mocks.reattached = true;
    mocks.rollouts.set(SID, { sessionId: SID, conversationId: ROLLOUT_ID, cwd: "/w", startedAt: 1 });
    spawn()(SID, null, null, "/w", false);
    expect(mocks.noteReport.at(-1)).toBe(dummyDeps.noteReport);
  });

  it("re-arms activity from the hydrated mapping on a tmux reattach, without a resume argv", () => {
    mocks.reattached = true;
    mocks.rollouts.set(SID, { sessionId: SID, conversationId: ROLLOUT_ID, cwd: "/w", startedAt: 1 });
    spawn()(SID, null, null, "/w", false);
    // restoreOpenTurn: the surviving process may be MID-TURN right now, and tailing from the
    // end alone would show it idle until that turn's end boundary arrives.
    expect(mocks.tracked).toEqual([{ sessionId: SID, file: `/codex-root/rollout-${ROLLOUT_ID}.jsonl`, mode: { startAtEnd: true, restoreOpenTurn: true } }]);
    expect(mocks.watcherRuns).toBe(0);
    expect(mocks.argv.at(-1)).not.toContain("resume");
    // The mapping is already on disk with the cwd the session really runs in; a reattach request's
    // cwd is the least trustworthy value on this path and must not overwrite it.
    expect(mocks.remembered).toEqual([]);
  });

  // No mapping means the restart came before the survivor's FIRST turn — no rollout exists yet,
  // but its first prompt may still be coming. The appear-watcher must run exactly as it does for
  // a fresh session, or that rollout is never recorded and a later cold reconnect starts a new
  // conversation instead of resuming this one (Codex review on #1538).
  it("falls back to the appear-watcher on a tmux reattach with no known rollout", async () => {
    mocks.reattached = true;
    spawn()(SID, null, null, "/w", false);
    await settle();
    expect(mocks.tracked).toEqual([]);
    expect(mocks.watcherRuns).toBe(1);
  });

  // #3283: the mapping was lost while the rollout already existed, so it predates the snapshot and
  // the appear-watcher can never see it. The file the survivor holds open is adopted instead —
  // tailed from the END with the open turn restored, exactly as a mapped reattach, so no turn that
  // finished before the restart is announced again.
  describe("a tmux reattach with no mapping and a rollout already written (#3283)", () => {
    beforeEach(() => {
      mocks.reattached = true;
    });

    it("adopts the rollout the survivor holds open, records it, and runs no watcher", async () => {
      mocks.openRollout = OPEN_ROLLOUT;
      mocks.before = [OPEN_ROLLOUT];
      spawn()(SID, null, null, "/w", false);
      await settle();
      expect(mocks.tracked).toEqual([{ sessionId: SID, file: OPEN_ROLLOUT, mode: { startAtEnd: true, restoreOpenTurn: true } }]);
      expect(mocks.remembered).toEqual([{ sessionId: SID, conversationId: OPEN_ID, cwd: "/w" }]);
      expect(claimedCodexRollouts.has(OPEN_ROLLOUT)).toBe(true);
      expect(mocks.watcherRuns).toBe(0);
    });

    // A survivor running for days writes into a day folder the snapshot never listed, so "not in the
    // snapshot" does not mean new — reading it whole would announce every finished turn again.
    it("tails a rollout the snapshot did not list from the end too", async () => {
      mocks.openRollout = OPEN_ROLLOUT;
      spawn()(SID, null, null, "/w", false);
      await settle();
      expect(mocks.tracked).toEqual([{ sessionId: SID, file: OPEN_ROLLOUT, mode: { startAtEnd: true, restoreOpenTurn: true } }]);
    });

    it("refuses a conversation the log maps to another session, and watches instead", async () => {
      mocks.openRollout = OPEN_ROLLOUT;
      mocks.before = [OPEN_ROLLOUT];
      mocks.rollouts.set("other", { sessionId: "other", conversationId: OPEN_ID, cwd: "/w", startedAt: 1 });
      spawn()(SID, null, null, "/w", false);
      await settle();
      expect(mocks.tracked).toEqual([]);
      expect(mocks.remembered).toEqual([]);
      expect(mocks.watcherRuns).toBe(1);
    });

    it("leaves a rollout claimed while the probe ran, and watches instead", async () => {
      let answer: (file: string | null) => void = () => {};
      mocks.probe = () => new Promise((resolve) => (answer = resolve));
      spawn()(SID, null, null, "/w", false);
      await settle(); // the probe starts after the scheduled log is re-read
      claimedCodexRollouts.add(OPEN_ROLLOUT);
      answer(OPEN_ROLLOUT);
      await settle();
      expect(mocks.tracked).toEqual([]);
      expect(mocks.remembered).toEqual([]);
      expect(mocks.watcherRuns).toBe(1);
    });

    it.each([
      { whose: "this session's", owner: SID, adopted: 1 },
      { whose: "another's", owner: "other", adopted: 0 },
    ])("adopts one that is already known for $whose: $adopted", async ({ owner, adopted }) => {
      mocks.openRollout = OPEN_ROLLOUT;
      claimedCodexRollouts.add(OPEN_ROLLOUT);
      noteOwnCodexRollout(owner, OPEN_ROLLOUT);
      spawn()(SID, null, null, "/w", false);
      await settle();
      expect(mocks.remembered).toHaveLength(adopted);
    });

    it("adopts nothing for a pty replaced while the probe ran", async () => {
      let answer: (file: string | null) => void = () => {};
      mocks.probe = () => new Promise((resolve) => (answer = resolve));
      const entry = spawn()(SID, null, null, "/w", false);
      await settle(); // the probe starts after the scheduled log is re-read
      ptys.set(SID, { ...entry });
      answer(OPEN_ROLLOUT);
      await settle();
      expect(mocks.tracked).toEqual([]);
      expect(mocks.remembered).toEqual([]);
      expect(claimedCodexRollouts.size).toBe(0);
    });

    it("watches as before when the probe fails", async () => {
      mocks.probe = () => Promise.reject(new Error("lsof: not found"));
      spawn()(SID, null, null, "/w", false);
      await settle();
      expect(mocks.tracked).toEqual([]);
      expect(mocks.watcherRuns).toBe(1);
    });
  });

  // The hook's command is a constant, so what makes it this session's is the environment it runs
  // in: the override without the id posts nothing anyone can attribute.
  it.skipIf(process.platform === "win32")("registers the permission hook on an interactive spawn, with the session in the env", () => {
    spawn()(SID, null, null, "/w", false);
    expect(mocks.argv.at(-1)).toContain(codexPermissionHookOverride());
    expect(mocks.envs.at(-1)).toMatchObject({ MULMOTERMINAL_SESSION_ID: SID });
    expect(mocks.envs.at(-1)?.MULMOTERMINAL_PORT).toMatch(/^\d+$/);
  });

  // A scheduled run is attributed its rollout by the seed it types, never by timing (codex-run-seed.ts);
  // every other fresh session keeps the timing rule.
  it("watches for the rollout by its seed only when the spawn asks to be attributed by it", async () => {
    const { watchForCodexSession } = await import("../../../../../server/agents/codex/codex-session.js");
    const seedOf = () => vi.mocked(watchForCodexSession).mock.calls.at(-1)?.[2]?.seed;
    spawn()(SID, null, null, "/w", false, { initialPrompt: "the seed", attributeBySeed: true });
    expect(seedOf()).toBe("the seed");
    spawn()(SID, null, null, "/w", false, { initialPrompt: "the seed" });
    expect(seedOf()).toBeNull();
    spawn()(SID, null, null, "/w", false);
    expect(seedOf()).toBeNull();
  });

  // The rollout a fresh session discovers is its own new one, so it is read whole: its first turn's
  // end, which a scheduled run's outcome is, is already in it.
  it("tails a rollout a fresh session finds from its start", async () => {
    mocks.found = { id: ROLLOUT_ID, file: OPEN_ROLLOUT };
    spawn()(SID, null, null, "/w", false, { initialPrompt: "the seed", attributeBySeed: true });
    await settle();
    expect(mocks.remembered).toEqual([{ sessionId: SID, conversationId: ROLLOUT_ID, cwd: "/w" }]);
    expect(mocks.tracked).toEqual([{ sessionId: SID, file: OPEN_ROLLOUT, mode: { startAtEnd: false } }]);
  });

  // A scheduled run's seed is not kept past its first spawn, so after a restart neither the open-file
  // probe nor the timing watcher could tell its rollout from another chat's in the same folder.
  it("adopts and watches nothing for a scheduled session reattached with no mapping", async () => {
    mocks.reattached = true;
    mocks.scheduled.add(SID);
    mocks.openRollout = OPEN_ROLLOUT;
    spawn()(SID, null, null, "/w", false);
    await settle();
    expect(mocks.tracked).toEqual([]);
    expect(mocks.remembered).toEqual([]);
    expect(mocks.watcherRuns).toBe(0);
  });

  // The mark may come from another server on this home after this one read the log at boot.
  it("re-reads the scheduled log before recovering, and recovers nothing for a run marked since", async () => {
    mocks.reattached = true;
    mocks.appended.push(SID);
    mocks.openRollout = OPEN_ROLLOUT;
    spawn()(SID, null, null, "/w", false);
    await settle();
    expect(mocks.tracked).toEqual([]);
    expect(mocks.watcherRuns).toBe(0);
  });

  it("starts neither the probe nor a watcher until the scheduled log has been read", async () => {
    let finishRead = () => {};
    mocks.logRead = new Promise<void>((resolve) => (finishRead = resolve));
    mocks.reattached = true;
    let probed = 0;
    mocks.probe = async () => {
      probed += 1;
      return null;
    };
    spawn()(SID, null, null, "/w", false);
    await settle();
    expect(probed).toBe(0);
    expect(mocks.watcherRuns).toBe(0);
    finishRead();
    await settle();
    expect(probed).toBe(1);
    expect(mocks.watcherRuns).toBe(1);
  });

  // An unreadable log cannot say the session is NOT a scheduled run, so nothing is recovered.
  it("recovers nothing when the scheduled log cannot be read", async () => {
    mocks.reattached = true;
    mocks.logReadable = false;
    mocks.openRollout = OPEN_ROLLOUT;
    spawn()(SID, null, null, "/w", false);
    await settle();
    expect(mocks.tracked).toEqual([]);
    expect(mocks.watcherRuns).toBe(0);
  });

  // A seed prompt is typed once the screen settles, and the one-time trust dialog would take it.
  it("registers no permission hook when the spawn types a seed prompt", () => {
    spawn()(SID, null, null, "/w", false, { initialPrompt: "run the collection action" });
    expect(mocks.argv.at(-1)).not.toContain(codexPermissionHookOverride());
  });

  // The seed is typed once codex's startup output goes QUIET, and the relay's onOutput tap is the
  // only thing that tells the auto-run about output. Advance only as far as the quiet window: the
  // auto-run also has a cap that types regardless, so running every timer would pass with the tap
  // unwired.
  describe("a seed prompt", () => {
    const QUIET_MS = 1000;
    const SUBMIT_MS = 150;
    const PASTED_SEED = "\x1b[200~run the collection action\x1b[201~";
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    it("is submitted once codex's output goes quiet", () => {
      spawn()(SID, null, null, "/w", false, { initialPrompt: "run the collection action" });
      // Exactly one listener, the relay's: the auto-run hears output through its tap, not through a
      // second onData of its own (pty-relay.ts), and feeding only that listener is what proves it.
      expect(mocks.onData).toHaveLength(1);
      mocks.onData[0]?.("codex banner");
      vi.advanceTimersByTime(QUIET_MS);
      expect(mocks.writes).toEqual([PASTED_SEED]);
      vi.advanceTimersByTime(SUBMIT_MS);
      expect(mocks.writes).toEqual([PASTED_SEED, "\r"]);
    });

    // The seed a scheduled run is attributed by is the one it types; skipping the typing would leave
    // its rollout unattributable and the run filed as failed.
    it("is typed just the same when the spawn is attributed by it", () => {
      spawn()(SID, null, null, "/w", false, { initialPrompt: "run the collection action", attributeBySeed: true });
      mocks.onData[0]?.("codex banner");
      vi.advanceTimersByTime(QUIET_MS);
      vi.advanceTimersByTime(SUBMIT_MS);
      expect(mocks.writes).toEqual([PASTED_SEED, "\r"]);
    });
  });
});
