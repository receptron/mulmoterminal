// @vitest-environment node
// The chat's sender empties Claude's input box with a Ctrl-C before it types. Stop in the chat ends
// with a Ctrl-C of its own, and Claude Code exits on a second one inside its double-press window —
// so a message sent right after Stop on a turn that had already finished must not be cleared for.
import type { OpenDialog } from "../../../server/session/activity/open-dialogs.js";
import type { WriteOutcome } from "../../../server/infra/process/write-outcome";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const host = vi.hoisted(() => ({
  ptys: new Map<string, unknown>(),
  activity: new Map<string, { working?: boolean; presumedIdle?: boolean; dialogs?: readonly OpenDialog[] }>(),
  lastHookEvent: new Map<string, string>(),
  promptCounts: new Map<string, number>(),
  promptCountWhenHostTyped: new Map<string, number>(),
}));

vi.mock("../../../server/session/registry.js", () => host);
const config = vi.hoisted((): { submit: string | undefined } => ({ submit: undefined }));
vi.mock("../../../server/config/config-routes.js", () => ({ getTerminalSubmit: () => config.submit }));
const pane = vi.hoisted((): { ways: string[]; write: (chunk: string) => WriteOutcome; screen: string | null; onRead: () => void } => ({
  onRead: () => undefined,
  ways: [],
  write: () => "refused",
  screen: null,
}));
vi.mock("../../../server/infra/process/tmux.js", async (original) => ({
  ...(await original<object>()),
  tmuxIsPsmux: () => false,
  tmuxClearStartupMark: async () => undefined,
  tmuxCaptureAgentScreenAsync: async () => (pane.onRead(), pane.screen),
  tmuxWriteToPane: (_id: string, chunk: string) => (pane.ways.push("alone"), pane.write(chunk)),
  tmuxTypeToAgent: (_id: string, chunk: string) => (pane.ways.push("agent"), pane.write(chunk)),
}));

const { hostMayClearBox, interruptChatSession, sendAnswerToSession, sendChatToSession, sendToSession } =
  await import("../../../server/session/session-input.js");
const { ctrlCWouldExit, noteInput, forgetUserInputClock, writeForHost } = await import("../../../server/session/write-to-session.js");
const { InputBlockedError, NotTypedError, SubmitLostError } = await import("../../../server/backends/remoteHost/terminalInput.js");
const { forgetAgentStartup, noteAgentHook, noteAgentStarted } = await import("../../../server/session/agent-startup.js");
const { awaitFirstPrompt } = await import("../../../server/session/own-text.js");
const { textLeftInBox } = await import("../../../server/session/left-in-box.js");
const { CLEAR_BOX_AFTER_MS } = await import("../../../common/chatSend.js");
const { CLAUDE_EXIT_WINDOW_MS, EXIT_WINDOW_MARGIN_MS } = await import("../../../server/session/ctrl-c-exit-window.js");

const CTRL_C = "\x03";
const SUBMIT_DELAY_MS = 200;
let seq = 0;

/** A Claude session that has finished its turn, and every chunk typed into it. */
function idleClaude(): { id: string; written: string[] } {
  seq += 1;
  const id = `sess-${seq}`;
  const written: string[] = [];
  host.ptys.set(id, { agent: "claude", term: { write: (chunk: string) => written.push(chunk) } });
  host.activity.set(id, { working: false });
  host.lastHookEvent.set(id, "Stop");
  return { id, written };
}

async function send(id: string): Promise<void> {
  const out = sendChatToSession(id, "next", { multiline: true });
  await vi.advanceTimersByTimeAsync(SUBMIT_DELAY_MS);
  await out;
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("the chat's clear after a Ctrl-C", () => {
  it("clears the box first when no Ctrl-C has reached the session", async () => {
    const { id, written } = idleClaude();
    await send(id);
    expect(written[0]?.startsWith(CTRL_C)).toBe(true);
    forgetUserInputClock(id);
  });

  it("does not clear right after Stop's Ctrl-C, which would be the press that exits Claude", async () => {
    const { id, written } = idleClaude();
    noteInput(id, CTRL_C);
    vi.advanceTimersByTime(CLAUDE_EXIT_WINDOW_MS - 300);
    await send(id);
    expect(written[0]).toBeDefined();
    expect(written.join("")).not.toContain(CTRL_C);
    expect(written[0]).toContain("next");
    forgetUserInputClock(id);
  });

  it("clears again once the window has passed", async () => {
    const { id, written } = idleClaude();
    noteInput(id, CTRL_C);
    vi.advanceTimersByTime(CLAUDE_EXIT_WINDOW_MS + EXIT_WINDOW_MARGIN_MS + 1);
    await send(id);
    expect(written[0]?.startsWith(CTRL_C)).toBe(true);
    forgetUserInputClock(id);
  });

  it("does not count a keystroke that carries no Ctrl-C", async () => {
    const { id, written } = idleClaude();
    noteInput(id, "\x1b");
    await send(id);
    expect(written[0]?.startsWith(CTRL_C)).toBe(true);
    forgetUserInputClock(id);
  });

  it("forgets the Ctrl-C with the session", async () => {
    const { id, written } = idleClaude();
    noteInput(id, CTRL_C);
    forgetUserInputClock(id);
    await send(id);
    expect(written[0]?.startsWith(CTRL_C)).toBe(true);
  });
});

// As an answer is sent: the sender takes another way where it is told what may block it.
const answerWith = (id: string, text: string) => sendAnswerToSession(id, text, { blocked: async () => false, multiline: true });

describe("an answer, beside what else the host types", () => {
  const senders = { answer: answerWith, chat: (id: string, text: string) => sendChatToSession(id, text, { multiline: true }), board: sendToSession };
  it.each([
    ["answer", "chat"],
    ["chat", "answer"],
    ["answer", "board"],
    ["board", "answer"],
  ] as const)("submits the %s before it types the %s", async (first, second) => {
    const { id, written } = idleClaude();
    const sends = [first, second].map((name) => senders[name](id, `the ${name}`));
    await vi.advanceTimersByTimeAsync(2 * SUBMIT_DELAY_MS);
    await Promise.all(sends);
    expect(written).toEqual([expect.stringContaining(`the ${first}`), "\r", expect.stringContaining(`the ${second}`), "\r"]);
    forgetUserInputClock(id);
  });

  it("empties the box once for the turn it starts, as the chat's does", async () => {
    const { id, written } = idleClaude();
    const answer = answerWith(id, "Right");
    await vi.advanceTimersByTimeAsync(CLAUDE_EXIT_WINDOW_MS + EXIT_WINDOW_MARGIN_MS + 1);
    await answer;
    await send(id);
    expect(written.map((chunk) => chunk.startsWith(CTRL_C))).toEqual([true, false, false, false]);
    forgetUserInputClock(id);
  });
});

describe("an answer's own bytes", () => {
  it.each([
    ["claude", "esc-cr", " ", "\x1b\r"],
    ["claude", "cr", " ", "\r"],
    ["codex", "esc-cr", "", "\r"],
  ])("for %s with %s end so that its Enter submits", async (agent, submit, ending, enter) => {
    const { id, written } = idleClaude();
    config.submit = submit;
    host.ptys.set(id, { agent, term: { write: (chunk: string) => written.push(chunk) } });
    const answer = answerWith(id, "see @docs");
    await vi.advanceTimersByTimeAsync(SUBMIT_DELAY_MS);
    await answer;
    config.submit = undefined;
    expect(written).toEqual([`${agent === "claude" ? CTRL_C : ""}\x1b[200~see @docs${ending}\x1b[201~`, enter]);
    forgetUserInputClock(id);
  });

  it("may have reached Claude though tmux did not say so: what follows does not clear, which would exit it", async () => {
    const { id, written } = idleClaude();
    host.ptys.set(id, { agent: "claude", tmux: true, recordsExit: true, term: { write: (chunk: string) => written.push(chunk) } });
    pane.write = (chunk) => (written.push(chunk) > 1 ? "written" : "unsure"); // only the first is not confirmed
    const answer = expect(answerWith(id, "Right")).rejects.toThrow("did not confirm");
    await vi.advanceTimersByTimeAsync(SUBMIT_DELAY_MS);
    await answer;
    expect(hostMayClearBox(id)).toBe(false);
    await send(id);
    expect(written.map((chunk) => chunk.includes(CTRL_C))).toEqual([true, false, false, false]);
    await vi.advanceTimersByTimeAsync(CLAUDE_EXIT_WINDOW_MS + EXIT_WINDOW_MARGIN_MS + 1);
    expect(hostMayClearBox(id)).toBe(true);
    forgetUserInputClock(id);
  });
});

it("types each send by the writer meant for it: only an answer needs the agent's pane alone and out of history", async () => {
  const { id } = idleClaude();
  host.ptys.set(id, { agent: "claude", tmux: true, recordsExit: true, term: {} });
  pane.write = () => "written";
  const ways = async (sending: () => Promise<unknown>) => {
    pane.ways.length = 0;
    const sent = sending();
    await vi.advanceTimersByTimeAsync(CLEAR_BOX_AFTER_MS);
    await sent;
    return new Set(pane.ways);
  };
  expect(await ways(() => sendChatToSession(id, "x", {}))).toEqual(new Set(["agent"]));
  expect(await ways(() => sendToSession(id, "x"))).toEqual(new Set(["agent"]));
  expect(await ways(() => interruptChatSession(id))).toEqual(new Set(["agent"]));
  expect(await ways(() => sendAnswerToSession(id, "x"))).toEqual(new Set(["alone"]));
  forgetUserInputClock(id);
});

it.each(["permission", "form", "question"] as const)(
  "types no message while a %s is on record, a subagent's too, whose Enter would answer it, and leaves an answer to its own check",
  async (kind) => {
    const { id, written } = idleClaude();
    const opened = { working: false, dialogs: [{ kind, at: Date.now(), agentId: "helper", toolUseId: "q" }] };
    host.activity.set(id, opened);
    await expect(sendChatToSession(id, "x", {})).rejects.toThrow(InputBlockedError);
    await expect(sendToSession(id, "x")).rejects.toThrow(InputBlockedError);
    expect(written).toEqual([]);
    const sent = answerWith(id, "x");
    await vi.advanceTimersByTimeAsync(SUBMIT_DELAY_MS);
    await sent;
    expect(written).toHaveLength(2);
  },
);

describe("a message, while a permission is on record that the user has typed into since", () => {
  const MENU = "Do you want to proceed?\n❯ 1. Yes\n  2. No\n";
  const IDLE = "❯ \n";
  const senders = { chat: (id: string) => sendChatToSession(id, "x", {}), board: (id: string) => sendToSession(id, "x") };
  const asking = (): { id: string; written: string[] } => {
    const session = idleClaude();
    host.ptys.set(session.id, { agent: "claude", tmux: true, recordsExit: true, term: {} });
    pane.write = (chunk) => (session.written.push(chunk), "written");
    host.activity.set(session.id, { working: false, dialogs: [{ kind: "permission", at: Date.now(), call: "digest" }] });
    vi.advanceTimersByTime(1000);
    noteInput(session.id, "\x1b");
    vi.advanceTimersByTime(10_000);
    return session;
  };
  afterEach(() => {
    pane.screen = null;
  });

  it.each([
    ["chat", MENU, false],
    ["board", MENU, false],
    ["chat", null, false],
    ["board", null, false],
    ["chat", IDLE, true],
    ["board", IDLE, true],
  ] as const)("by the %s sender with the screen %j: typed %s", async (sender, screen, isTyped) => {
    const { id, written } = asking();
    pane.screen = screen;
    const sent = senders[sender](id).then(
      () => true,
      (err: unknown) => (err instanceof InputBlockedError ? false : err),
    );
    await vi.advanceTimersByTimeAsync(SUBMIT_DELAY_MS);
    expect(await sent).toBe(isTyped);
    expect(written.at(-1)).toBe(isTyped ? "\r" : undefined);
    forgetUserInputClock(id);
  });

  it.each(["chat", "board"] as const)("keeps the Enter of the %s sender when the menu is there again after its text", async (sender) => {
    const { id, written } = asking();
    pane.screen = IDLE;
    const sent = expect(senders[sender](id)).rejects.toThrow(InputBlockedError);
    await vi.advanceTimersByTimeAsync(1);
    pane.screen = MENU;
    await vi.advanceTimersByTimeAsync(SUBMIT_DELAY_MS);
    await sent;
    expect(written).toHaveLength(1);
    expect(written).not.toContain("\r");
    forgetUserInputClock(id);
  });
});

it("types no reply over a screen the agent shows before its first hook, and types it after", async () => {
  const { id, written } = idleClaude();
  noteAgentStarted(id, false, true);
  await expect(sendToSession(id, "x")).rejects.toThrow(InputBlockedError);
  expect(written).toEqual([]);
  noteAgentHook(id);
  const sent = sendToSession(id, "x");
  await vi.advanceTimersByTimeAsync(SUBMIT_DELAY_MS);
  await sent;
  expect(written.at(-1)).toBe("\r");
  forgetUserInputClock(id);
  forgetAgentStartup(id);
});

it.each([
  ["the chat", sendChatToSession],
  ["everyone else", sendToSession],
])("takes nothing from %s after an Enter that may have gone to a popup, until the startup screen is gone", async (_who, sender) => {
  const { id, written } = idleClaude();
  host.ptys.set(id, { agent: "claude", tmux: true, recordsExit: true, term: {} });
  pane.write = (chunk) => (written.push(chunk), "written");
  pane.screen = "Trust this folder?\n❯ 1. Yes\n  2. No";
  noteAgentStarted(id, false, true);
  noteInput(id, "\r");
  await expect(sender(id, "x")).rejects.toThrow(InputBlockedError);
  expect(written).toEqual([]);
  pane.screen = "❯ \n  ? for shortcuts";
  const sent = sender(id, "x");
  await vi.advanceTimersByTimeAsync(SUBMIT_DELAY_MS);
  await sent;
  expect(written.at(-1)).toBe("\r");
  forgetUserInputClock(id);
  forgetAgentStartup(id);
});

describe.each([
  ["the chat", sendChatToSession],
  ["everyone else", sendToSession],
])("an agent started again under the same id, for %s", (_who, sender) => {
  const restart = (id: string, written: string[]): void => {
    host.ptys.set(id, { agent: "claude", tmux: true, recordsExit: true, term: {} });
    pane.write = (chunk) => (written.push(chunk), "written");
    noteAgentStarted(id, false, true);
  };

  it("gets nothing of a message that was checked against the one before it", async () => {
    const { id, written } = idleClaude();
    // The restart comes as the screen is read for a dialog, after the startup screen was asked about.
    host.ptys.set(id, { agent: "claude", tmux: true, recordsExit: true, term: {} });
    host.activity.set(id, { working: false, dialogs: [{ kind: "permission", at: Date.now() - 1, call: "ls" }] });
    noteInput(id, "\u001b");
    pane.onRead = () => {
      host.activity.set(id, { working: false });
      restart(id, written);
    };
    await expect(sender(id, "x")).rejects.toThrow(NotTypedError);
    pane.onRead = () => undefined;
    forgetUserInputClock(id);
    expect(written).toEqual([]);
    forgetAgentStartup(id);
  });

  it.each<[string, (id: string) => void]>([
    ["is ready", noteAgentHook],
    ["may be at its startup screen", () => undefined],
    ["has a dialog open", (id) => (noteAgentHook(id), host.activity.set(id, { dialogs: [{ kind: "question", at: Date.now() }] }))],
  ])("does not get the Enter of one that was typed before, whether it %s", async (_state, reach) => {
    const { id, written } = idleClaude();
    const sent = sender(id, "x");
    const failed = expect(sent).rejects.toThrow(SubmitLostError);
    await vi.advanceTimersByTimeAsync(1);
    restart(id, written);
    reach(id);
    await vi.advanceTimersByTimeAsync(SUBMIT_DELAY_MS);
    await failed;
    expect(written).toHaveLength(1);
    forgetAgentStartup(id);
  });
});

describe.each([
  ["the chat", sendChatToSession],
  ["everyone else", sendToSession],
  ["an answer", sendAnswerToSession],
])("the text of a message from %s", (_who, sender) => {
  /** Sends into a session whose Enter ends as told, and says whether its text counts as left there. */
  const leftBy = async (enter: WriteOutcome, paste: WriteOutcome = "written"): Promise<{ id: string; left: boolean }> => {
    const { id } = idleClaude();
    host.ptys.set(id, { agent: "claude", tmux: true, recordsExit: true, term: {} });
    pane.write = (chunk) => (chunk === "\r" ? enter : paste);
    const sent = sender(id, "x").catch(() => undefined);
    await vi.advanceTimersByTimeAsync(1);
    expect(textLeftInBox(id)).toBe(true);
    await vi.advanceTimersByTimeAsync(SUBMIT_DELAY_MS);
    await sent;
    return { id, left: textLeftInBox(id) };
  };

  it("is not left in the box once its Enter was confirmed", async () => {
    expect((await leftBy("written")).left).toBe(false);
  });

  it("is left there when its paste was not confirmed, whatever became of its Enter", async () => {
    expect((await leftBy("written", "unsure")).left).toBe(true);
  });

  it.each<[WriteOutcome]>([["refused"], ["unsure"]])("stays there when Stop's keys were %s", async (keys) => {
    const { id } = await leftBy("refused");
    pane.write = (chunk) => (chunk === CTRL_C ? keys : "written");
    vi.advanceTimersByTime(CLAUDE_EXIT_WINDOW_MS + EXIT_WINDOW_MARGIN_MS);
    await interruptChatSession(id);
    await vi.advanceTimersByTimeAsync(CLEAR_BOX_AFTER_MS);
    expect(textLeftInBox(id)).toBe(true);
  });

  it.each<[WriteOutcome]>([["refused"], ["unsure"]])("is left there when its Enter was %s, until the chat's Stop empties the box", async (enter) => {
    const { id, left } = await leftBy(enter);
    expect(left).toBe(true);
    pane.write = () => "written";
    vi.advanceTimersByTime(CLAUDE_EXIT_WINDOW_MS + EXIT_WINDOW_MARGIN_MS);
    await interruptChatSession(id);
    await vi.advanceTimersByTimeAsync(CLEAR_BOX_AFTER_MS);
    expect(textLeftInBox(id)).toBe(false);
  });
});

describe("the chat's Stop, typed by the host", () => {
  const ESCAPE = "\x1b";

  it.each<[WriteOutcome, string[]]>([
    ["unsure", [ESCAPE, CTRL_C]],
    ["refused", [ESCAPE]],
  ])("does not say that it stopped when its Escape is %s", async (outcome, keys) => {
    const { id, written } = idleClaude();
    host.ptys.set(id, { agent: "claude", tmux: true, recordsExit: true, term: {} });
    pane.write = (chunk) => {
      written.push(chunk);
      return outcome;
    };
    expect(await interruptChatSession(id)).toBe(false);
    await vi.advanceTimersByTimeAsync(CLEAR_BOX_AFTER_MS);
    expect(written).toEqual(keys);
    forgetUserInputClock(id);
  });

  it("types Escape at once and the Ctrl-C after it, for Claude", async () => {
    const { id, written } = idleClaude();
    expect(await interruptChatSession(id)).toBe(true);
    expect(written).toEqual([ESCAPE]);
    await vi.advanceTimersByTimeAsync(CLEAR_BOX_AFTER_MS);
    expect(written).toEqual([ESCAPE, CTRL_C]);
    forgetUserInputClock(id);
  });

  it("leaves what the user has typed into the terminal since", async () => {
    const { id, written } = idleClaude();
    await interruptChatSession(id);
    noteInput(id, "since");
    await vi.advanceTimersByTimeAsync(CLEAR_BOX_AFTER_MS);
    expect(written).toEqual([ESCAPE]);
    await interruptChatSession(id);
    await vi.advanceTimersByTimeAsync(CLEAR_BOX_AFTER_MS);
    expect(written).toEqual([ESCAPE, ESCAPE, CTRL_C]);
    forgetUserInputClock(id);
  });

  it("types nothing for a Stop that was given up while it waited its turn", async () => {
    const { id, written } = idleClaude();
    let isGivenUp = false;
    const before = sendChatToSession(id, "first", { multiline: true });
    const stopped = interruptChatSession(id, () => isGivenUp);
    isGivenUp = true;
    await vi.advanceTimersByTimeAsync(SUBMIT_DELAY_MS + CLEAR_BOX_AFTER_MS);
    await before;
    expect(await stopped).toBe(false);
    expect(written.at(-1)).toBe("\r");
    expect(written).not.toContain(ESCAPE);
    forgetUserInputClock(id);
  });

  it("types no Ctrl-C into another agent, where that key quits", async () => {
    const { id, written } = idleClaude();
    host.ptys.set(id, { agent: "codex", term: { write: (chunk: string) => written.push(chunk) } });
    await interruptChatSession(id);
    await vi.advanceTimersByTimeAsync(CLEAR_BOX_AFTER_MS);
    expect(written).toEqual([ESCAPE]);
  });

  it("types no Ctrl-C inside the window another one armed, where it would exit Claude", async () => {
    const { id, written } = idleClaude();
    noteInput(id, CTRL_C);
    await interruptChatSession(id);
    await vi.advanceTimersByTimeAsync(CLEAR_BOX_AFTER_MS);
    expect(written).toEqual([ESCAPE]);
    forgetUserInputClock(id);
  });

  it("says so when the session has no live terminal here", async () => {
    expect(await interruptChatSession("sess-none")).toBe(false);
  });

  // The race this replaces: Stop went over the browser's socket and the send over HTTP, so the send
  // could reach the PTY first — emptied by Stop's Ctrl-C, or clearing just before it and making it
  // the press that exits Claude. In one queue the send waits for the Ctrl-C and then does not clear.
  it("writes a send made right after Stop behind Stop's Ctrl-C, with no clear of its own", async () => {
    const { id, written } = idleClaude();
    await interruptChatSession(id);
    const out = sendChatToSession(id, "next", { multiline: true });
    await vi.advanceTimersByTimeAsync(CLEAR_BOX_AFTER_MS + SUBMIT_DELAY_MS);
    await out;
    expect(written.slice(0, 2)).toEqual([ESCAPE, CTRL_C]);
    expect(written.slice(2).join("")).not.toContain(CTRL_C);
    expect(written[2]).toContain("next");
    forgetUserInputClock(id);
  });
});

describe("the host's own writes start the window too", () => {
  it("counts a Ctrl-C the host wrote", () => {
    const { id } = idleClaude();
    expect(ctrlCWouldExit(id)).toBe(false);
    expect(writeForHost(id, CTRL_C)).toBe("written");
    expect(ctrlCWouldExit(id)).toBe(true);
    forgetUserInputClock(id);
  });

  it("does not count one that reached no terminal", () => {
    expect(writeForHost("sess-gone", CTRL_C)).toBe("refused");
    expect(ctrlCWouldExit("sess-gone")).toBe(false);
  });

  it("does not count a Ctrl-C byte the browser sent inside a paste", () => {
    const { id } = idleClaude();
    noteInput(id, "\x1b[200~a\x03b\x1b[201~");
    expect(ctrlCWouldExit(id)).toBe(false);
    forgetUserInputClock(id);
  });
});

// The gate of the chat's and the phone's senders starts from this.
describe("hostMayClearBox", () => {
  it("lets an idle Claude's box be cleared", () => {
    const { id } = idleClaude();
    expect(hostMayClearBox(id)).toBe(true);
  });

  it("refuses one that only its own record calls idle", () => {
    const { id } = idleClaude();
    host.activity.set(id, { working: false, presumedIdle: true });
    expect(hostMayClearBox(id)).toBe(false);
  });

  it("refuses inside the window a Ctrl-C armed, and allows it again after", () => {
    const { id } = idleClaude();
    noteInput(id, CTRL_C);
    expect(hostMayClearBox(id)).toBe(false);
    vi.advanceTimersByTime(CLAUDE_EXIT_WINDOW_MS + EXIT_WINDOW_MARGIN_MS + 1);
    expect(hostMayClearBox(id)).toBe(true);
    forgetUserInputClock(id);
  });

  it("refuses a running turn, an unknown state, another agent, and a session with no terminal", () => {
    const { id } = idleClaude();
    host.activity.set(id, { working: true });
    expect(hostMayClearBox(id)).toBe(false);
    host.activity.delete(id);
    expect(hostMayClearBox(id)).toBe(false);
    const other = idleClaude();
    host.ptys.set(other.id, { agent: "codex", term: { write: () => 0 } });
    expect(hostMayClearBox(other.id)).toBe(false);
    expect(hostMayClearBox("sess-none")).toBe(false);
  });
});

it("types no line of the host's own before a first prompt that is still to come", async () => {
  const { id, written } = idleClaude();
  const terminal = awaitFirstPrompt(id, Date.now() + 60_000, () => undefined);
  await expect(sendToSession(id, "x")).rejects.toThrow(InputBlockedError);
  expect(written).toEqual([]);
  terminal.onPromptSent();
  const sent = sendToSession(id, "x");
  await vi.advanceTimersByTimeAsync(SUBMIT_DELAY_MS);
  await sent;
  expect(written.join("")).toContain("x");
});
