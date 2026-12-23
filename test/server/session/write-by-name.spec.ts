// @vitest-environment node
// Which way each writer reaches a session (#4228): in tmux by its name, elsewhere through the pty.
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { fakePtyEntry } from "../../helpers/fakePtyEntry";

const tmux = vi.hoisted(() => ({ psmux: false, takes: true, typed: [] as string[][], alone: [] as string[][] }));
vi.mock("../../../server/infra/process/tmux.js", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  tmuxIsPsmux: () => tmux.psmux,
  tmuxTypeIntoSession: (...given: string[]) => tmux.typed.push(given) > 0 && tmux.takes,
  tmuxWriteToPane: (...given: string[]) => tmux.alone.push(given) > 0 && tmux.takes,
}));
const { ptys } = await import("../../../server/session/registry.js");
const { ctrlCWouldExit, forgetUserInputClock, otherWriteCount, stopWatchingOtherWrites, watchOtherWrites, writeAnswerKey, writeToAgentPane, writeToSession } =
  await import("../../../server/session/write-to-session.js");

const ID = "s-by-name";
const CTRL_C = "\x03";
const client = vi.fn();
const attach = (isTmux: boolean) => ptys.set(ID, fakePtyEntry({ tmux: isTmux, term: { ...fakePtyEntry({}).term, write: client } }));

beforeEach(() => {
  client.mockReset();
  Object.assign(tmux, { psmux: false, takes: true, typed: [], alone: [] });
});
afterEach(() => {
  ptys.delete(ID);
  forgetUserInputClock(ID);
  stopWatchingOtherWrites(ID);
});

it.each([
  ["what is sent", writeToSession],
  ["a dialog's answer", writeAnswerKey],
])("names the session for %s in tmux, so that nothing over its pane takes it", (_what, write) => {
  attach(true);
  expect(write(ID, "x")).toBe(true);
  expect(tmux.typed).toEqual([[ID, "x"]]);
  tmux.takes = false;
  expect(write(ID, "y")).toBe(false);
  expect(client).not.toHaveBeenCalled();
});

it.each([
  ["without tmux", false, false],
  ["in psmux", true, true],
])("writes through the pty %s, and says so when that throws", (_where, isTmux, psmux) => {
  attach(isTmux);
  tmux.psmux = psmux;
  expect([writeToSession, writeAnswerKey, writeToAgentPane].map((write) => write(ID, "x"))).toEqual([true, true, true]);
  expect(client.mock.calls).toEqual([["x"], ["x"], ["x"]]);
  client.mockImplementation(() => {
    throw new Error("gone");
  });
  expect(writeToSession(ID, "x")).toBe(false);
  expect([tmux.typed, tmux.alone]).toEqual([[], []]);
});

it("writes nowhere for a session with no terminal here", () => {
  expect([writeToSession, writeAnswerKey, writeToAgentPane].map((write) => write(ID, "x"))).toEqual([false, false, false]);
  expect([tmux.typed, tmux.alone]).toEqual([[], []]);
});

it("asks for the agent's pane alone only where the writer does", () => {
  attach(true);
  writeToAgentPane(ID, "x");
  expect([tmux.typed, tmux.alone]).toEqual([[], [[ID, "x"]]]);
});

it("counts everything but an answer's keys as somebody else typing", () => {
  attach(true);
  watchOtherWrites(ID, "t1");
  writeAnswerKey(ID, "x");
  expect(otherWriteCount(ID)).toBe(0);
  writeToSession(ID, "x");
  expect(otherWriteCount(ID)).toBe(1);
});

it("takes a Ctrl-C that tmux does not confirm for one that may have arrived, and one the pty refused for none", () => {
  tmux.takes = false;
  attach(true);
  writeToSession(ID, CTRL_C);
  expect(ctrlCWouldExit(ID)).toBe(true);
  forgetUserInputClock(ID);
  attach(false);
  client.mockImplementation(() => {
    throw new Error("gone");
  });
  writeToSession(ID, CTRL_C);
  expect(ctrlCWouldExit(ID)).toBe(false);
});
