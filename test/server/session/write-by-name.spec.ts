// @vitest-environment node
// Which way each writer reaches a session (#4228): in tmux by its name, elsewhere through the pty.
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { WriteOutcome } from "../../../server/infra/process/write-outcome";
import { fakePtyEntry } from "../../helpers/fakePtyEntry";

const tmux = vi.hoisted(() => ({
  psmux: false,
  takes: "written" as WriteOutcome,
  typed: [] as string[][],
  toAgent: [] as string[][],
  beside: [] as string[][],
  alone: [] as string[][],
}));
vi.mock("../../../server/infra/process/tmux.js", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  tmuxIsPsmux: () => tmux.psmux,
  tmuxTypeIntoSession: (...given: string[]) => (tmux.typed.push(given), tmux.takes),
  tmuxTypeBesideAgent: (...given: string[]) => (tmux.beside.push(given), tmux.takes),
  tmuxTypeToAgent: (...given: string[]) => (tmux.toAgent.push(given), tmux.takes),
  tmuxWriteToPane: (...given: string[]) => (tmux.alone.push(given), tmux.takes),
}));
const { ptys } = await import("../../../server/session/registry.js");
const {
  ctrlCWouldExit,
  forgetUserInputClock,
  lastWriteMs,
  otherWriteCount,
  writeCount,
  writeForHost,
  setOnTypedByName,
  stopWatchingOtherWrites,
  watchOtherWrites,
  writeAnswerKey,
  writeToAgentPane,
  writeBesideAgent,
} = await import("../../../server/session/write-to-session.js");

const ID = "s-by-name";
const CTRL_C = "\x03";
const client = vi.fn();
const attach = (isTmux: boolean, agent: "claude" | "shell" = "claude") =>
  ptys.set(ID, fakePtyEntry({ agent, recordsExit: isTmux && agent !== "shell", tmux: isTmux, term: { ...fakePtyEntry({}).term, write: client } }));

beforeEach(() => {
  client.mockReset();
  Object.assign(tmux, { psmux: false, takes: "written", typed: [], toAgent: [], beside: [], alone: [] });
});
afterEach(() => {
  ptys.delete(ID);
  forgetUserInputClock(ID);
  stopWatchingOtherWrites(ID);
});

it.each([
  ["the phone's typing beside the agent", writeBesideAgent, "claude", "beside"],
  ["what the host sends", writeForHost, "claude", "toAgent"],
  ["what the host sends", writeForHost, "shell", "typed"],
  ["a dialog's answer", writeAnswerKey, "claude", "toAgent"],
] as const)("names the session for %s in tmux, so that nothing over its pane takes it", (_what, write, agent, way) => {
  attach(true, agent);
  expect(write(ID, "x")).toBe("written");
  expect({ typed: tmux.typed, toAgent: tmux.toAgent, beside: tmux.beside, alone: tmux.alone }).toEqual({
    typed: [],
    toAgent: [],
    beside: [],
    alone: [],
    [way]: [[ID, "x"]],
  });
  (["refused", "unsure"] as const).forEach((outcome) => {
    tmux.takes = outcome;
    expect(write(ID, "y")).toBe(outcome);
  });
  expect(client).not.toHaveBeenCalled();
});

it.each([
  ["without tmux", false, false],
  ["in psmux", true, true],
])("writes through the pty %s, and says so when that throws", (_where, isTmux, psmux) => {
  attach(isTmux);
  tmux.psmux = psmux;
  expect([writeForHost, writeAnswerKey, writeToAgentPane].map((write) => write(ID, "x"))).toEqual(Array(3).fill("written"));
  expect(client.mock.calls).toEqual(Array(3).fill(["x"]));
  client.mockImplementation(() => {
    throw new Error("gone");
  });
  expect(writeForHost(ID, "x")).toBe("refused");
  expect([tmux.typed, tmux.alone]).toEqual([[], []]);
});

it("types beside the agent only where tmux can say whose pane it is", () => {
  const refuses = () => expect(writeBesideAgent(ID, "x")).toBe("refused");
  attach(false);
  refuses();
  attach(true, "shell");
  refuses();
  attach(true);
  tmux.psmux = true;
  refuses();
  expect([client.mock.calls, tmux.beside]).toEqual([[], []]);
});

it("writes nowhere for a session with no terminal here", () => {
  expect([writeBesideAgent, writeAnswerKey, writeToAgentPane].map((write) => write(ID, "x"))).toEqual(["refused", "refused", "refused"]);
  expect([tmux.typed, tmux.alone]).toEqual([[], []]);
});

it("asks for the agent's pane alone only where the writer does", () => {
  attach(true);
  (["written", "unsure", "refused"] as const).forEach((outcome) => {
    tmux.takes = outcome;
    expect(writeToAgentPane(ID, "x")).toBe(outcome);
  });
  expect([tmux.typed, tmux.alone]).toEqual([[], [1, 2, 3].map(() => [ID, "x"])]);
});

it("tells the browser's copy-mode check of what may have been typed by name, and of nothing else", () => {
  const told = vi.fn();
  setOnTypedByName(told);
  const writes = [writeBesideAgent, writeForHost, writeToAgentPane, writeAnswerKey];
  attach(false);
  writes.forEach((write) => write(ID, "x"));
  attach(true);
  tmux.takes = "refused";
  writes.forEach((write) => write(ID, "x"));
  expect(told).not.toHaveBeenCalled();
  (["written", "unsure"] as const).forEach((outcome) => {
    told.mockClear();
    tmux.takes = outcome;
    writes.forEach((write) => write(ID, "x"));
    expect(told.mock.calls).toEqual(Array(4).fill([ID]));
  });
  setOnTypedByName(null);
});

it("counts everything but an answer's keys as somebody else typing", () => {
  attach(true);
  watchOtherWrites(ID, "t1");
  writeAnswerKey(ID, "x");
  expect(otherWriteCount(ID)).toBe(0);
  writeBesideAgent(ID, "x");
  expect(otherWriteCount(ID)).toBe(1);
});

it("counts nothing that was refused, which moved no dialog, and what may have arrived", () => {
  attach(true);
  watchOtherWrites(ID, "t1");
  const writes = [writeBesideAgent, writeForHost, writeToAgentPane, writeAnswerKey];
  tmux.takes = "refused";
  writes.forEach((write) => write(ID, "x"));
  expect([otherWriteCount(ID), writeCount(ID), lastWriteMs(ID)]).toEqual([0, 0, null]);
  tmux.takes = "unsure";
  writes.forEach((write) => write(ID, "x"));
  expect([otherWriteCount(ID), writeCount(ID), lastWriteMs(ID)]).toEqual([3, 4, expect.any(Number)]);
});

it.each<[WriteOutcome, boolean]>([
  ["written", true],
  ["unsure", true],
  ["refused", false],
])("a Ctrl-C that is %s makes a second one exit Claude: %s", (outcome, wouldExit) => {
  attach(true);
  tmux.takes = outcome;
  [writeBesideAgent, writeToAgentPane].forEach((write) => {
    write(ID, CTRL_C);
    expect(ctrlCWouldExit(ID)).toBe(wouldExit);
    forgetUserInputClock(ID);
  });
});
