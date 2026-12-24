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
const { ptys } = await import("../../../server/session/registry.js");
const { atStartupScreen, forgetAgentStartup, noteAgentStarted } = await import("../../../server/session/agent-startup.js");
const { ctrlCWouldExit, forgetUserInputClock, msSinceUserInput, noteInput, otherWriteCount, stopWatchingOtherWrites, watchOtherWrites, writeCount } =
  await import("../../../server/session/write-to-session.js");
const { createConnectionHandlers } = await import("../../../server/session/pty/pty-connection.js");
const { fakePty, fakePtyEntry } = await import("../../helpers/fakePtyEntry");

const [CELL, OTHER] = ["11111111-1111-4111-8111-111111111111", "22222222-2222-4222-8222-222222222222"];
const CLIENT = 41;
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

it("counts for both, with a Ctrl-C among the keys", async () => {
  noteInput(CELL, "\u001b[B", CLIENT);
  await settle();
  expect([seenBy(CELL), seenBy(OTHER)]).toEqual([
    [true, true, true, false],
    [true, true, true, false],
  ]);
  noteInput(CELL, "\u0003", CLIENT);
  expect(seenBy(OTHER)).toEqual([true, true, true, true]);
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

it("keeps nothing for a session with no terminal here", async () => {
  ptys.delete(OTHER);
  noteInput(CELL, "x", CLIENT);
  await settle();
  expect(seenBy(OTHER)).toEqual([false, false, false, false]);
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
