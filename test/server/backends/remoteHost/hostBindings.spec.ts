// @vitest-environment node
//
// The WIRING of the phone's "open a terminal here" command, not the rule it calls.
//
// `decideLaunchTerminal` is pure and has its own spec; what this file covers is which facts the
// host hands it. That is where #2181 lived — the rule was right and the binding asked the wrong
// table, so a session the phone could SEE a directory for could not have a terminal opened in it.
// A spec over the rule alone stays green through that, which is why this one drives the binding.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import type { PtyEntry } from "../../../../server/session/types.js";

const SURVIVOR_SESSION = "22222222-2222-4222-8222-222222222222";
const LIVE_CWD = "/repo/live";
const REMEMBERED_CWD = "/repo/remembered";

const { typed, initRemoteHostBackend, sessionCwd, markUnplacedSession, noteUserSession, tmuxHeldSessionIdsAsync, tmuxHeldIfInstalled } = vi.hoisted(() => ({
  typed: { agentInFront: true, chunks: [] as string[][], enter: "written" },
  initRemoteHostBackend: vi.fn(),
  sessionCwd: vi.fn<(id: string) => string | null>(() => null),
  markUnplacedSession: vi.fn(),
  noteUserSession: vi.fn(),
  // The EXACT list of session ids tmux holds. `tmuxHasSession` is deliberately not used by the
  // code under test: tmux resolves `-t NAME` by prefix, so probing cannot answer "this one".
  tmuxHeldSessionIdsAsync: vi.fn<() => Promise<string[] | null>>(async () => []),
  tmuxHeldIfInstalled: vi.fn<() => Promise<string[] | null>>(async () => []),
}));

vi.mock("../../../../server/backends/remoteHost/index.js", () => ({ initRemoteHostBackend }));
vi.mock("../../../../server/session/user-sessions.js", () => ({ noteUserSession }));
// Only the session listing is stubbed; shelling out to the real tmux would make this spec depend
// on whatever sessions happen to be running on the machine it is executed on.
vi.mock("../../../../server/infra/process/tmux.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../../server/infra/process/tmux.js")>()),
  tmuxHeldSessionIdsAsync,
  tmuxHeldIfInstalled,
}));
// `ptys` stays the REAL map — it is half of the lookup under test. Only the persisted side is
// stubbed, because recording a cwd for real appends to a file under MULMOTERMINAL_HOME, and the
// map's own persistence is registry.ts's business and has its own coverage.
vi.mock("../../../../server/session/registry.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../../server/session/registry.js")>()),
  sessionCwd,
  markUnplacedSession,
}));

vi.mock("../../../../server/session/write-to-session.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../../server/session/write-to-session.js")>()),
  writeForHost: (_id: string, chunk: string) => {
    if (!typed.agentInFront) return "refused";
    typed.chunks.push(["agent", chunk]);
    return chunk === "\r" ? typed.enter : "written";
  },
  writeBesideAgent: (_id: string, chunk: string) => {
    if (typed.agentInFront) return "refused";
    typed.chunks.push(["in front", chunk]);
    return chunk === "\r" ? typed.enter : "written";
  },
}));

import { createTerminalSessionHandlers } from "../../../../server/backends/remoteHost/handlers/terminalSession.js";
import { initRemoteHost } from "../../../../server/backends/remoteHost/hostBindings.js";
import { sendChatToSession } from "../../../../server/session/session-input.js";
import { activity, lastHookEvent, ptys } from "../../../../server/session/registry.js";
import { noteBox, textLeftInBox } from "../../../../server/session/left-in-box.js";
import { noteAgentHook, forgetAgentStartup } from "../../../../server/session/agent-startup.js";
import { randomUUID } from "node:crypto";
import { LAUNCH_TERMINAL_CHANNEL } from "../../../../common/launchAgent.js";

type LaunchTerminal = (agent: unknown, sessionId: unknown) => Promise<{ ok: true } | { ok: false; error: string }>;

// The host only reads `.cwd` off the entry for this command; the rest of PtyEntry is a live pty
// and a socket that a wiring test has no business constructing.
const putLivePty = (id: string, cwd: string) => ptys.set(id, { cwd } as unknown as PtyEntry);

describe("initRemoteHost — launchTerminal wiring", () => {
  let publishToOne: ReturnType<typeof vi.fn>;
  let launchTerminal: LaunchTerminal;

  beforeEach(() => {
    ptys.clear();
    sessionCwd.mockReturnValue(null);
    tmuxHeldSessionIdsAsync.mockResolvedValue([]);
    initRemoteHostBackend.mockClear();
    publishToOne = vi.fn(() => true);
    initRemoteHost({
      spawnClaudePty: vi.fn(),
      toolStores: { toolCallsStore: { get: vi.fn() } },
      outputBufferLimit: 1024,
      publishToOne,
      subscriberCount: () => 1,
    } as never);
    launchTerminal = initRemoteHostBackend.mock.calls[0][0].launchTerminal;
  });

  afterEach(() => ptys.clear());

  // #2181. tmux survives a server restart by design, so this is the state after EVERY restart —
  // and the phone's own session list shows these rows WITH a directory, because it resolves one
  // the same way this now does.
  it("opens a terminal for a session that outlived a restart, in its remembered directory", async () => {
    sessionCwd.mockReturnValue(REMEMBERED_CWD);
    tmuxHeldSessionIdsAsync.mockResolvedValue([SURVIVOR_SESSION]);
    expect(await launchTerminal("claude", SURVIVOR_SESSION)).toEqual({ ok: true });
    // The agent is asserted too, and with a different value below: publishing a fixed one would
    // open a shell for a phone that asked for Claude — right directory, wrong program.
    expect(publishToOne).toHaveBeenCalledWith(LAUNCH_TERMINAL_CHANNEL, { agent: "claude", cwd: REMEMBERED_CWD });
  });

  // Where the agent is ACTUALLY running wins over the note on disk: a cell relaunched somewhere
  // else keeps its id and not its directory.
  it("prefers the live pty's directory over the remembered one", async () => {
    sessionCwd.mockReturnValue(REMEMBERED_CWD);
    putLivePty(SURVIVOR_SESSION, LIVE_CWD);
    // No tmux needed: a live pty is existence enough.
    expect(await launchTerminal("codex", SURVIVOR_SESSION)).toEqual({ ok: true });
    expect(publishToOne).toHaveBeenCalledWith(LAUNCH_TERMINAL_CHANNEL, { agent: "codex", cwd: LIVE_CWD });
  });

  // The remembered-cwd log is append-only and the phone's list is built from live ptys and tmux,
  // so an id in the log but in neither is one the phone could only have replayed. Serving it would
  // start a process in whatever that path is NOW (Codex review on PR #2190).
  it("refuses a remembered directory whose session no longer exists here", async () => {
    sessionCwd.mockReturnValue(REMEMBERED_CWD); // still on disk from weeks ago
    expect(await launchTerminal("claude", SURVIVOR_SESSION)).toEqual({ ok: false, error: expect.stringContaining("no longer running here") });
    expect(publishToOne).not.toHaveBeenCalled();
  });

  // The other half of the same hazard, and the one a shape test does NOT catch: a FULL uuid can be
  // a strict prefix of a longer tmux session name. Measured on tmux 3.6a — with only
  // `mt-<uuid>-suffix` running, `has-session -t mt-<uuid>` exits 0, and so do capture-pane and
  // display-message. Comparing against the listed names cannot do that (#2192).
  it("refuses a session that only exists as the prefix of a LONGER tmux name", async () => {
    tmuxHeldSessionIdsAsync.mockResolvedValue([`${SURVIVOR_SESSION}-suffix`]);
    sessionCwd.mockReturnValue(REMEMBERED_CWD);
    expect(await launchTerminal("claude", SURVIVOR_SESSION)).toEqual({ ok: false, error: expect.stringContaining("no longer running here") });
    expect(publishToOne).not.toHaveBeenCalled();
  });

  // tmux could not be ASKED — absent, or the socket unreadable. `tmuxHeldSessionIdsAsync` answers
  // null for that, and null is not "no sessions": it is "existence cannot be proven". Reading it as
  // "exists" would put every append-only remembered directory back in reach the moment tmux
  // hiccupped, which is the whole class this guard closes (Codex review, PR #2190 round 4).
  it("refuses when tmux could not be asked at all, rather than trusting the remembered directory", async () => {
    tmuxHeldSessionIdsAsync.mockResolvedValue(null);
    sessionCwd.mockReturnValue(REMEMBERED_CWD);
    expect(await launchTerminal("claude", SURVIVOR_SESSION)).toEqual({ ok: false, error: expect.stringContaining("no longer running here") });
    expect(publishToOne).not.toHaveBeenCalled();
  });

  // A malformed id never reaches tmux at all — cheaper, and it keeps junk out of a subprocess
  // argument.
  it("refuses an id that is not a session id, without asking tmux", async () => {
    tmuxHeldSessionIdsAsync.mockResolvedValue([SURVIVOR_SESSION]);
    sessionCwd.mockReturnValue(REMEMBERED_CWD);
    expect(await launchTerminal("claude", SURVIVOR_SESSION.slice(0, 8))).toEqual({ ok: false, error: expect.stringContaining("no longer running here") });
    expect(tmuxHeldSessionIdsAsync).not.toHaveBeenCalled();
    expect(publishToOne).not.toHaveBeenCalled();
  });

  it("still refuses a session nothing knows a directory for", async () => {
    tmuxHeldSessionIdsAsync.mockResolvedValue([SURVIVOR_SESSION]);
    expect(await launchTerminal("claude", SURVIVOR_SESSION)).toEqual({ ok: false, error: expect.stringContaining("no working directory known") });
    expect(publishToOne).not.toHaveBeenCalled();
  });

  // The directory resolving is not the whole answer: the grid lives in the browser, so with no tab
  // connected there is nothing to open the cell.
  it("refuses when no browser took the request, even though the directory resolved", async () => {
    sessionCwd.mockReturnValue(REMEMBERED_CWD);
    tmuxHeldSessionIdsAsync.mockResolvedValue([SURVIVOR_SESSION]);
    publishToOne.mockReturnValueOnce(false);
    expect((await launchTerminal("claude", SURVIVOR_SESSION)).ok).toBe(false);
    expect(publishToOne).toHaveBeenCalledOnce();
  });
});

// #2228. The phone has no grid, so the session is marked unplaced for the next grid to adopt — and
// the mark has to carry the agent, or that grid attaches a codex session on Claude's endpoint,
// which starts Claude in its place (#2227).
describe("initRemoteHost — issue start wiring", () => {
  type SpawnIssueSeed = (agent: string, cwd: string, seed: string, run: boolean) => Promise<unknown>;

  it("spawns the agent asked for and marks it unplaced as that agent", async () => {
    initRemoteHostBackend.mockClear();
    markUnplacedSession.mockClear();
    const spawnIssueSession = vi.fn(async (agent: string) => ({ sessionId: "s-issue", agent, seedRuns: true }));
    initRemoteHost({
      spawnClaudePty: vi.fn(),
      spawnIssueSession,
      toolStores: { toolCallsStore: { get: vi.fn() } },
      outputBufferLimit: 1024,
      publishToOne: vi.fn(() => true),
      subscriberCount: () => 1,
    } as never);
    const spawnIssueSeed: SpawnIssueSeed = initRemoteHostBackend.mock.calls[0][0].spawnIssueSeed;
    await expect(spawnIssueSeed("codex", "/wt/7-x", "GitHub issue #7", false)).resolves.toEqual({ sessionId: "s-issue", agent: "codex", seedRuns: true });
    // The phone offers no account, so its issue sessions run on the default login (#2226).
    expect(spawnIssueSession).toHaveBeenCalledWith("codex", "/wt/7-x", "GitHub issue #7", false, null);
    expect(markUnplacedSession).toHaveBeenCalledWith("s-issue", "codex", true, "/wt/7-x");
    expect(noteUserSession).toHaveBeenCalledWith("s-issue");
  });
});

describe("initRemoteHost — closing a session from the phone (#4360)", () => {
  type Close = (sessionId: string, expiresAt?: number) => Promise<{ ok: boolean }>;
  const closeWith = (endAndCloseCell: (id: string) => boolean): Close => {
    initRemoteHostBackend.mockClear();
    initRemoteHost({ toolStores: { toolCallsStore: { get: vi.fn() } }, outputBufferLimit: 1024, endAndCloseCell } as never);
    const { closeTerminalSession } = initRemoteHostBackend.mock.calls[0][0];
    return (sessionId, expiresAt = Date.now() + 60_000) => closeTerminalSession({ sessionId, expiresAt });
  };
  afterEach(() => {
    ptys.delete(SURVIVOR_SESSION);
    tmuxHeldIfInstalled.mockResolvedValue([]);
  });

  it("ends one that only tmux holds, and answers ok once tmux lacks it", async () => {
    tmuxHeldIfInstalled.mockResolvedValue([SURVIVOR_SESSION]);
    const end = vi.fn(() => {
      tmuxHeldIfInstalled.mockResolvedValue([]);
      return true;
    });
    expect((await closeWith(end)(SURVIVOR_SESSION)).ok).toBe(true);
    expect(end.mock.calls).toEqual([[SURVIVOR_SESSION]]);
  });

  it("ends one with a terminal here", async () => {
    putLivePty(SURVIVOR_SESSION, LIVE_CWD);
    expect((await closeWith((id) => ptys.delete(id))(SURVIVOR_SESSION)).ok).toBe(true);
    expect(ptys.has(SURVIVOR_SESSION)).toBe(false);
  });

  it("leaves one open when the request is past its time by this computer's clock", async () => {
    putLivePty(SURVIVOR_SESSION, LIVE_CWD);
    const end = vi.fn(() => true);
    expect((await closeWith(end)(SURVIVOR_SESSION, Date.now() - 1)).ok).toBe(false);
    expect(end).not.toHaveBeenCalled();
  });

  it("does not say that one is closed when tmux does not answer", async () => {
    tmuxHeldIfInstalled.mockResolvedValue(null);
    expect((await closeWith(() => true)(SURVIVOR_SESSION)).ok).toBe(false);
  });
});

describe("initRemoteHost — a chat from the phone", () => {
  it("is one the user opened (#4308)", () => {
    initRemoteHostBackend.mockClear();
    noteUserSession.mockClear();
    initRemoteHost({ spawnClaudePty: vi.fn(), toolStores: { toolCallsStore: { get: vi.fn() } }, outputBufferLimit: 1024 } as never);
    const { chatId } = initRemoteHostBackend.mock.calls[0][0].spawnChat("hello");
    expect(noteUserSession.mock.calls).toEqual([[chatId]]);
  });
});

describe("initRemoteHost — what the phone types", () => {
  const idleClaude = (): string => {
    const id = randomUUID();
    ptys.set(id, { agent: "claude", cwd: LIVE_CWD, term: {} } as unknown as PtyEntry);
    activity.set(id, { working: false, at: Date.now() });
    lastHookEvent.set(id, "Stop");
    noteAgentHook(id);
    return id;
  };
  afterEach(() => {
    [...ptys.keys()].forEach((id) => {
      ptys.delete(id);
      activity.delete(id);
      lastHookEvent.delete(id);
      forgetAgentStartup(id);
      noteBox(id, false);
    });
  });

  it.each([
    [true, "agent"],
    [false, "in front"],
  ])("goes to the agent alone while its pane is in front (%s), and otherwise to the pane the phone shows", async (agentInFront, pane) => {
    Object.assign(typed, { agentInFront, chunks: [], enter: "written" });
    initRemoteHostBackend.mockClear();
    initRemoteHost({ spawnClaudePty: vi.fn(), toolStores: { toolCallsStore: { get: vi.fn() } }, outputBufferLimit: 1024 } as never);
    const { sendTerminalInput } = createTerminalSessionHandlers(initRemoteHostBackend.mock.calls[0][0]);
    await sendTerminalInput({ sessionId: SURVIVOR_SESSION, text: "ls" });
    expect(typed.chunks).toEqual([
      [pane, "\x1b[200~ls\x1b[201~"],
      [pane, "\r"],
    ]);
  });

  const phone = (): ((session: string, text: string) => Promise<unknown>) => {
    Object.assign(typed, { agentInFront: true, chunks: [], enter: "written" });
    initRemoteHostBackend.mockClear();
    initRemoteHost({ spawnClaudePty: vi.fn(), toolStores: { toolCallsStore: { get: vi.fn() } }, outputBufferLimit: 1024 } as never);
    const { sendTerminalInput } = createTerminalSessionHandlers(initRemoteHostBackend.mock.calls[0][0]);
    return async (sessionId, text) => sendTerminalInput({ sessionId, text });
  };
  const written = (): string[] => typed.chunks.map(([, chunk]) => chunk ?? "");

  // Two queues would type paste, paste, Enter, Enter: one message made of two, and an empty one.
  it("waits for what the chat is sending there", async () => {
    const send = phone();
    await Promise.all([sendChatToSession(SURVIVOR_SESSION, "chat"), send(SURVIVOR_SESSION, "phone")]);
    expect(written()).toEqual(["\x1b[200~chat\x1b[201~", "\r", "\x1b[200~phone\x1b[201~", "\r"]);
  });

  // A second Ctrl-C would stop the turn the first message has just begun.
  it.each([[["phone", "chat"]], [["chat", "phone"]]])("empties an idle Claude's box for the first message of a turn alone: %s", async (order) => {
    const send = phone();
    const id = idleClaude();
    await Promise.all(order.map((who) => (who === "phone" ? send(id, who) : sendChatToSession(id, who))));
    expect(written().map((chunk) => chunk.replace(" \x1b", "\x1b"))).toEqual([
      `\x03\x1b[200~${order[0] ?? ""}\x1b[201~`,
      "\r",
      `\x1b[200~${order[1] ?? ""}\x1b[201~`,
      "\r",
    ]);
  });

  it.each([
    ["its newest hook does not say that the box is free", "PreToolUse", {}],
    ["only its own record calls it idle", "Stop", { presumedIdle: true }],
  ])("does not empty the box of a Claude that is not working when %s", async (_why, hook, record) => {
    const send = phone();
    const id = idleClaude();
    lastHookEvent.set(id, hook);
    activity.set(id, { working: false, at: Date.now(), ...record });
    await send(id, "x");
    expect(written().join("")).not.toContain("\x03");
  });

  it.each([
    ["is left in the agent's box when its Enter was refused", "refused", true],
    ["is not left there once that was confirmed", "written", false],
  ])("%s", async (_what, enter, left) => {
    const send = phone();
    const id = idleClaude();
    typed.enter = enter;
    await send(id, "x").catch(() => undefined);
    expect(textLeftInBox(id)).toBe(left);
  });

  it("says nothing of the agent's box when it goes to a pane beside it", async () => {
    const send = phone();
    const id = idleClaude();
    typed.agentInFront = false;
    await send(id, "ls");
    expect(textLeftInBox(id)).toBe(false);
    typed.enter = "refused";
    await send(id, "ls").catch(() => undefined);
    expect(textLeftInBox(id)).toBe(false);
    typed.enter = "written";
    noteBox(id, true);
    await send(id, "ls");
    expect(textLeftInBox(id)).toBe(true);
  });

  it("is not typed for an agent that took the place of the one it was sent to, while it waited", async () => {
    const send = phone();
    const id = idleClaude();
    const chat = sendChatToSession(id, "chat").catch(() => undefined);
    const sent = expect(send(id, "phone")).rejects.toThrow(id);
    ptys.set(id, { agent: "claude", cwd: LIVE_CWD, term: {} } as unknown as PtyEntry);
    await Promise.all([chat, sent]);
    expect(written().join("")).not.toContain("phone");
  });
});
