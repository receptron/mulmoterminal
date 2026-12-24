// @vitest-environment node
// What the user types in a cell whose tmux client they switched to another session counts for that session too.
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const tmux = vi.hoisted((): { shown: string | null; asked: number[] } => ({ shown: null, asked: [] }));
vi.mock("../../../server/infra/process/tmux.js", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  tmuxSessionShownBy: async (clientPid: number) => {
    tmux.asked.push(clientPid);
    return tmux.shown;
  },
}));
// The real one writes the user's own activity file.
vi.mock("../../../server/session/registry.js", async (original) => ({
  ...(await original<typeof import("../../../server/session/registry.js")>()),
  persistActivityState: () => undefined,
}));
const { ptys } = await import("../../../server/session/registry.js");
const { atStartupScreen, forgetAgentStartup, noteAgentStarted } = await import("../../../server/session/agent-startup.js");
const {
  ctrlCWouldExit,
  forgetUserInputClock,
  lastWriteMs,
  msSinceUserInput,
  noteInput,
  otherWriteCount,
  stopWatchingOtherWrites,
  watchOtherWrites,
  writeCount,
} = await import("../../../server/session/write-to-session.js");
const { dropDialogs, endDialogsOfOldProcess, noteDialogHook } = await import("../../../server/session/activity/dialog-record.js");
const { standingDialogs } = await import("../../../server/session/overview/standingDialogs.js");
const { interruptChatSession } = await import("../../../server/session/session-input.js");
const { typingInto } = await import("../../../server/session/asked/type-answer.js");
const { typingOnHost } = await import("../../../server/routes/ask-user-on-host.js");
const { CLEAR_BOX_AFTER_MS } = await import("../../../common/chatSend.js");
const { createConnectionHandlers } = await import("../../../server/session/pty/pty-connection.js");
const { fakePty, fakePtyEntry } = await import("../../helpers/fakePtyEntry");

const [CELL, OTHER] = ["11111111-1111-4111-8111-111111111111", "22222222-2222-4222-8222-222222222222"];
const CLIENT = 41;
const INPUT_BOX = "❯ \n  ? for shortcuts";
const settle = () => vi.advanceTimersByTimeAsync(200);
const seenBy = (id: string) => [otherWriteCount(id) > 0, writeCount(id) > 0, Number.isFinite(msSinceUserInput(id)), ctrlCWouldExit(id)];

beforeEach(() => {
  vi.useFakeTimers();
  Object.assign(tmux, { shown: OTHER, asked: [] });
  [CELL, OTHER].forEach((id) => {
    ptys.set(id, fakePtyEntry());
    watchOtherWrites(id, "dialog");
  });
});
afterEach(() => {
  [CELL, OTHER].forEach((id) => {
    ptys.delete(id);
    stopWatchingOtherWrites(id);
    forgetUserInputClock(id);
  });
  vi.useRealTimers();
});

it("counts for both", async () => {
  noteInput(CELL, "\u001b[B", CLIENT);
  await settle();
  expect([seenBy(CELL), seenBy(OTHER)]).toEqual([
    [true, true, true, false],
    [true, true, true, false],
  ]);
});

it("counts a Ctrl-C for the other only as a key: it may have gone to a popup over it", async () => {
  for (const count of [1, 2]) {
    noteInput(CELL, "\u0003", CLIENT);
    const typedAt = Date.now();
    await settle();
    expect([otherWriteCount(OTHER), writeCount(OTHER), lastWriteMs(OTHER)]).toEqual([count, count, typedAt - 1]);
  }
  expect([ctrlCWouldExit(CELL), ctrlCWouldExit(OTHER)]).toEqual([true, false]);
});

it.each([
  ["the cell shows its own session", CELL, "x", CLIENT],
  ["tmux does not say", null, "x", CLIENT],
  ["the terminal answered a query by itself", OTHER, "\u001b[?1;2c", CLIENT],
  ["it is no tmux session", OTHER, "x", undefined],
])("counts for no other one when %s", async (_when, shown, data, client) => {
  tmux.shown = shown;
  noteInput(CELL, data, client);
  await settle();
  expect(seenBy(OTHER)).toEqual([false, false, false, false]);
});

it("counts for one that has lost its own terminal, whose dialog is still there", async () => {
  ptys.delete(OTHER);
  noteInput(CELL, "x", CLIENT);
  await settle();
  expect(seenBy(OTHER)).toEqual([true, true, true, false]);
});

it("counts from when it was typed: not for a dialog that opened since", async () => {
  noteInput(CELL, "\u001b[B", CLIENT);
  const typedAt = Date.now();
  await vi.advanceTimersByTimeAsync(60);
  watchOtherWrites(OTHER, "opened since");
  await settle();
  expect([otherWriteCount(OTHER), lastWriteMs(OTHER), Date.now() - msSinceUserInput(OTHER)]).toEqual([0, typedAt - 1, typedAt]);
  noteInput(CELL, "\u001b[B", CLIENT);
  expect(otherWriteCount(OTHER)).toBe(1);
});

it("tells a key from the dialog that opened in the same tick, and with the clock set back", async () => {
  noteInput(CELL, "\u001b[B", CLIENT);
  watchOtherWrites(OTHER, "opened since");
  await settle();
  expect(otherWriteCount(OTHER)).toBe(0);
  vi.setSystemTime(Date.now() - 100_000);
  noteInput(OTHER, "\u001b[B");
  noteInput(CELL, "\u001b[B", CLIENT);
  expect([otherWriteCount(OTHER), lastWriteMs(OTHER)]).toEqual([2, Date.now()]);
});

it("counts nothing for a new process under the other's id, whatever ended the old one", async () => {
  noteInput(CELL, "x", CLIENT);
  await settle();
  endDialogsOfOldProcess(OTHER);
  watchOtherWrites(OTHER, "of the new one");
  tmux.shown = null;
  noteInput(CELL, "x", CLIENT);
  await settle();
  expect(otherWriteCount(OTHER)).toBe(0);
});

// overview/dismissedDialog.ts takes a write of the same tick for one after the dialog.
it.each([
  ["heard of late", false],
  ["from a cell known to show it", true],
])("lets the screen close a dialog only for a key typed after it, %s", async (_how, isKnown) => {
  if (isKnown) {
    noteInput(CELL, "x", CLIENT);
    await settle();
  }
  noteInput(CELL, "x", CLIENT);
  noteDialogHook(OTHER, { event: "Notification", at: Date.now(), notificationType: "permission_prompt", toolName: "Bash" });
  await settle();
  const standing = async () => (await standingDialogs(OTHER, async () => INPUT_BOX)).length;
  expect(await standing()).toBe(1);
  // Known to show it still, though the cell was switched back: only a guess, and a wrong one.
  tmux.shown = CELL;
  noteInput(CELL, "x", CLIENT);
  expect(await standing()).toBe(1);
  await settle();
  expect(await standing()).toBe(1);
  tmux.shown = OTHER;
  noteInput(CELL, "\u001b", CLIENT);
  await settle();
  expect(await standing()).toBe(0);
  dropDialogs(OTHER);
});

it("does not take back what was typed in the other's own cell since", async () => {
  noteInput(CELL, "x", CLIENT);
  await vi.advanceTimersByTimeAsync(60);
  noteInput(OTHER, "x");
  const last = Date.now();
  await settle();
  expect([lastWriteMs(OTHER), Date.now() - msSinceUserInput(OTHER)]).toEqual([last, last]);
});

const typedInto = (id: string): string[] => {
  const written: string[] = [];
  ptys.set(id, fakePtyEntry({ agent: "claude", tmux: false, recordsExit: false, term: { ...fakePty(), write: (chunk: string) => void written.push(chunk) } }));
  return written;
};
const [BEFORE, AFTER] = ["before the host wrote", "after"];

// tmux says where a key went only after a moment, in which the host may write there itself.
it.each([
  [BEFORE, ["\u001b", "\u0003"]],
  [AFTER, ["\u001b"]],
])("keeps Stop from emptying the other's input box only of a key typed %s", async (when, keys) => {
  const written = typedInto(OTHER);
  if (when === BEFORE) noteInput(CELL, "x", CLIENT);
  await vi.advanceTimersByTimeAsync(50);
  await interruptChatSession(OTHER);
  if (when === AFTER) noteInput(CELL, "x", CLIENT);
  await vi.advanceTimersByTimeAsync(CLEAR_BOX_AFTER_MS);
  expect(written).toEqual(keys);
});

it.each([
  [BEFORE, "sent"],
  [AFTER, "unknown"],
])("holds back an answer's Enter only for a key typed %s", async (when, outcome) => {
  const written = typedInto(OTHER);
  if (when === BEFORE) noteInput(CELL, "x", CLIENT);
  await vi.advanceTimersByTimeAsync(50);
  const typed = typingInto(
    typingOnHost(
      undefined,
      async () => null,
      () => true,
    ),
    OTHER,
  )("an answer");
  await vi.advanceTimersByTimeAsync(20);
  if (when === AFTER) noteInput(CELL, "x", CLIENT);
  await vi.advanceTimersByTimeAsync(1000);
  expect([await typed, written.length]).toEqual([outcome, outcome === "sent" ? 2 : 1]);
});

it("does not take an Enter for an answer to the other one's startup screen", async () => {
  noteAgentStarted(OTHER, false, true);
  noteInput(CELL, "\r", CLIENT);
  await settle();
  noteInput(CELL, "\r", CLIENT);
  expect(atStartupScreen(OTHER)).toBe(true);
  forgetAgentStartup(OTHER);
});

it.each([
  [true, [CLIENT]],
  [false, []],
])("is told of the browser's keys with the client they go through (tmux: %s)", async (isTmux, asked) => {
  const nothing = (): void => {};
  const { handleClientFrame } = createConnectionHandlers({
    outputBufferLimit: 1024,
    cancelReap: nothing,
    reap: nothing,
    setWaiting: nothing,
    raiseDialog: nothing,
    armReapForDetached: nothing,
    terminalModesOf: () => [],
    redrawTerminal: nothing,
    checkTerminalSize: nothing,
    recheckTerminalSize: nothing,
    cancelTerminalSizeCheck: nothing,
    checkPaneMode: nothing,
    exitCopyMode: () => undefined,
  });
  const ws = { readyState: 1, OPEN: 1, send: nothing, close: nothing } as never;
  const entry = fakePtyEntry({ ws, tmux: isTmux, term: { ...fakePty(), pid: CLIENT } });
  handleClientFrame(entry, ws, { toString: () => JSON.stringify({ type: "input", data: "x" }) }, CELL);
  await settle();
  expect(tmux.asked).toEqual(asked);
});
