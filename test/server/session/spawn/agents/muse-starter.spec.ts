// @vitest-environment node
import { spawn } from "node:child_process";
import { expect, it, vi } from "vitest";
import * as processList from "../../../../../server/infra/process/process-list.js";
import * as tmuxPanes from "../../../../../server/infra/process/tmux.js";
import { startedByOwn, type StarterProbe } from "../../../../../server/session/spawn/agents/muse-starter.js";
import type { ProcessDetail } from "../../../../../server/infra/process/process-list.js";

const ID = "s1";
const AGE_S = 100;
const STARTED_AT_MS = Math.floor(Date.now() / 1000) * 1000 - AGE_S * 1000;
/** As `ps` prints it in UTC. */
const lstart = (atMs: number): string => {
  const [day, date, month, year, time] = new Date(atMs).toUTCString().replace(",", "").split(" ");
  return [day, month, date, time, year].join(" ");
};
const row = (pid: number, ppid: number, elapsedSeconds = AGE_S): ProcessDetail => ({
  pid,
  ppid,
  elapsedSeconds,
  cpuSeconds: 0,
  rssKb: 0,
  startedAt: lstart(STARTED_AT_MS + (AGE_S - elapsedSeconds) * 1000),
  command: "muse",
});
// 10 is the agent's pane, 11 the muse in it, 12 what that runs and 13 a muse there, 20 the pane of another session, or a shell beside it, with a muse, 30 one elsewhere.
const ROWS = [row(10, 1), row(11, 10), row(12, 11), row(13, 12), row(20, 1), row(21, 20), row(30, 1)];
const probe = (over: Partial<StarterProbe> = {}): StarterProbe => ({
  listProcesses: async () => ROWS,
  agentPanes: async () =>
    new Map([
      [ID, [10]],
      ["s2", [20]],
    ]),
  ...over,
});
const tmux = { tmux: true, term: { pid: 99 } };
const now = () => Date.now();
const ask = async (pid: number, recordedAtMs = now(), over: Partial<StarterProbe> = {}, terminal = tmux) => {
  const answer = await startedByOwn(ID, terminal, probe(over));
  return typeof answer === "function" ? answer({ pid, recordedAtMs }) : answer;
};

it("knows the agent's muse from one that it runs, one beside it and one elsewhere", async () => {
  expect(await Promise.all([11, 12, 13, 21, 30, 12345].map((pid) => ask(pid)))).toEqual([true, false, false, false, false, false]);
});

it("says that the agent is over when tmux answers and has no pane of it, and only then", async () => {
  expect(await ask(11, now(), { agentPanes: async () => new Map([["s2", [10]]]) })).toBe("over");
  expect(await ask(11, now(), { agentPanes: async () => null })).toBeNull();
});

it("goes by the terminal's own process without tmux", async () => {
  expect(await ask(10, now(), {}, { tmux: false, term: { pid: 10 } })).toBe(true);
  expect(await ask(11, now(), {}, { tmux: false, term: { pid: 10 } })).toBe(false);
});

it("does not take a session from before the process was started: its number was another's then", async () => {
  // `ps` tells the start in whole seconds.
  expect(await Promise.all([0, 1000, 1001, 1500, 10_000].map((ms) => ask(11, STARTED_AT_MS - ms)))).toEqual([true, true, false, false, false]);
});

it("knows the hour that comes twice when the clocks go back", async () => {
  const zone = process.env.TZ;
  process.env.TZ = "America/New_York";
  try {
    const secondHalfPastOne = Date.parse("2026-11-01T06:30:00Z");
    const listProcesses = async () => [{ ...row(11, 10), startedAt: lstart(secondHalfPastOne) }];
    expect(await ask(11, secondHalfPastOne - 1_800_000, { listProcesses })).toBe(false);
    expect(await ask(11, secondHalfPastOne, { listProcesses })).toBe(true);
  } finally {
    if (zone === undefined) delete process.env.TZ;
    else process.env.TZ = zone;
  }
});

it("cannot tell without the processes", async () => {
  expect(await ask(11, now(), { listProcesses: async () => null })).toBeNull();
});

it("asks tmux for the agent's pane alone, not for a shell's beside it, and ps for UTC", async () => {
  const listed = vi.spyOn(processList, "listProcessDetails").mockResolvedValue(ROWS);
  const panes = vi.spyOn(tmuxPanes, "tmuxPanePidsBySessionAsync").mockImplementation(async (isAgentOnly) => new Map([[ID, isAgentOnly ? [10] : [10, 20]]]));
  try {
    const isOwn = await startedByOwn(ID, tmux);
    if (typeof isOwn !== "function") throw new Error("no answer");
    expect([11, 21].map((pid) => isOwn({ pid, recordedAtMs: now() }))).toEqual([true, false]);
    expect(panes).toHaveBeenCalledOnce();
    expect(listed.mock.calls).toEqual([[{ TZ: "UTC0" }]]);
  } finally {
    vi.restoreAllMocks();
  }
});

it.skipIf(process.platform === "win32")("tells it of real processes", async () => {
  const child = spawn(process.execPath, ["-e", "setTimeout(() => {}, 30000)"]);
  try {
    const isOwn = await startedByOwn(
      ID,
      tmux,
      probe({ listProcesses: () => processList.listProcessDetails({ TZ: "UTC0" }), agentPanes: async () => new Map([[ID, [process.pid]]]) }),
    );
    if (typeof isOwn !== "function") throw new Error("the processes could not be listed");
    expect(isOwn({ pid: child.pid as number, recordedAtMs: Date.now() })).toBe(true);
    expect(isOwn({ pid: process.ppid, recordedAtMs: Date.now() })).toBe(false);
    expect(isOwn({ pid: child.pid as number, recordedAtMs: Date.now() - 3_600_000 })).toBe(false);
  } finally {
    child.kill();
  }
});
