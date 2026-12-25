// @vitest-environment node
import { spawn } from "node:child_process";
import { expect, it, vi } from "vitest";
import * as processList from "../../../../../server/infra/process/process-list.js";
import * as tmuxPanes from "../../../../../server/infra/process/tmux.js";
import { startedByOwn, type StarterProbe } from "../../../../../server/session/spawn/agents/muse-starter.js";
import type { ProcessDetail } from "../../../../../server/infra/process/process-list.js";

const ID = "s1";
const AGE_S = 100;
const row = (pid: number, ppid: number, elapsedSeconds = AGE_S): ProcessDetail => ({
  pid,
  ppid,
  elapsedSeconds,
  cpuSeconds: 0,
  rssKb: 0,
  startedAt: "",
  command: "muse",
});
// 10 is the agent's pane, 11 the muse in it, 20 a shell beside it with a muse, 30 one elsewhere.
const ROWS = [row(10, 1), row(11, 10), row(20, 1), row(21, 20), row(30, 1)];
const probe = (over: Partial<StarterProbe> = {}): StarterProbe => ({
  listProcesses: async () => ROWS,
  agentPanes: async () => new Map([[ID, [10]]]),
  ...over,
});
const tmux = { tmux: true, term: { pid: 99 } };
const now = () => Date.now();
const ask = async (pid: number, recordedAtMs = now(), over: Partial<StarterProbe> = {}, terminal = tmux) => {
  const answer = await startedByOwn(ID, terminal, probe(over));
  return typeof answer === "function" ? answer({ pid, recordedAtMs }) : answer;
};

it("knows the muse under the agent's pane from one beside it and one elsewhere", async () => {
  expect(await Promise.all([11, 21, 30, 12345].map((pid) => ask(pid)))).toEqual([true, false, false, false]);
});

it("says that the agent is over when tmux answers and has no pane of it, and only then", async () => {
  expect(await ask(11, now(), { agentPanes: async () => new Map([["s2", [10]]]) })).toBe("over");
  expect(await ask(11, now(), { agentPanes: async () => null })).toBeNull();
});

it("goes by the terminal's own process without tmux", async () => {
  expect(await ask(11, now(), {}, { tmux: false, term: { pid: 10 } })).toBe(true);
  expect(await ask(30, now(), {}, { tmux: false, term: { pid: 10 } })).toBe(false);
});

it("does not take a session from before the process was started: its number was another's then", async () => {
  expect(await ask(11, now() - (AGE_S + 10) * 1000)).toBe(false);
  expect(await ask(11, now() - (AGE_S - 1) * 1000)).toBe(true);
  // `ps` counts whole seconds.
  expect(await ask(11, now() - (AGE_S + 1) * 1000)).toBe(true);
});

it("cannot tell without the processes", async () => {
  expect(await ask(11, now(), { listProcesses: async () => null })).toBeNull();
});

it("does not take a process for younger than it is when tmux or ps answers late", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  try {
    const late =
      <T>(answer: T) =>
      async (): Promise<T> => {
        vi.setSystemTime(Date.now() + 10_000);
        return answer;
      };
    const start = Date.now();
    // Its age is told at the end of the listing at the latest, 20 seconds on: it began as this was written.
    const rows = [row(10, 1), row(11, 10, 10)];
    expect(await ask(11, start + 100, { agentPanes: late(new Map([[ID, [10]]])), listProcesses: late(rows) })).toBe(true);
    // And tmux's lateness is not counted in: this one was written before the process can have begun.
    vi.setSystemTime(start);
    expect(await ask(11, start - 3000, { agentPanes: late(new Map([[ID, [10]]])), listProcesses: late(rows) })).toBe(false);
  } finally {
    vi.useRealTimers();
  }
});

it("asks tmux for the agent's pane alone, not for a shell's beside it", async () => {
  vi.spyOn(processList, "listProcessDetails").mockResolvedValue(ROWS);
  const panes = vi.spyOn(tmuxPanes, "tmuxPanePidsBySessionAsync").mockImplementation(async (isAgentOnly) => new Map([[ID, isAgentOnly ? [10] : [10, 20]]]));
  try {
    const isOwn = await startedByOwn(ID, tmux);
    if (typeof isOwn !== "function") throw new Error("no answer");
    expect([11, 21].map((pid) => isOwn({ pid, recordedAtMs: now() }))).toEqual([true, false]);
    expect(panes).toHaveBeenCalledOnce();
  } finally {
    vi.restoreAllMocks();
  }
});

it.skipIf(process.platform === "win32")("tells it of real processes", async () => {
  const child = spawn(process.execPath, ["-e", "setTimeout(() => {}, 30000)"]);
  try {
    const isOwn = await startedByOwn(ID, { tmux: false, term: { pid: process.pid } });
    if (typeof isOwn !== "function") throw new Error("the processes could not be listed");
    expect(isOwn({ pid: child.pid as number, recordedAtMs: Date.now() })).toBe(true);
    expect(isOwn({ pid: process.ppid, recordedAtMs: Date.now() })).toBe(false);
    expect(isOwn({ pid: child.pid as number, recordedAtMs: Date.now() - 3_600_000 })).toBe(false);
  } finally {
    child.kill();
  }
});
