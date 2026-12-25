// @vitest-environment node
import { spawn } from "node:child_process";
import { expect, it } from "vitest";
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
  panePids: async (ofAgents) => new Map([[ID, ofAgents ? [10] : [10, 20]]]),
  ...over,
});
const tmux = { tmux: true, term: { pid: 99 } };
const now = () => Date.now();
const ask = async (pid: number, recordedAtMs = now(), over: Partial<StarterProbe> = {}, terminal = tmux) =>
  (await startedByOwn(ID, terminal, probe(over)))?.({ pid, recordedAtMs });

it("knows the muse under the agent's pane from one beside it and one elsewhere", async () => {
  expect(await Promise.all([11, 21, 30, 12345].map((pid) => ask(pid)))).toEqual([true, false, false, false]);
});

it("asks every pane of a session from before the agent's was marked", async () => {
  const unmarked = { panePids: async (ofAgents: boolean) => new Map(ofAgents ? [] : [[ID, [10]]]) };
  expect(await ask(11, now(), unmarked)).toBe(true);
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

it.each([
  ["processes", { listProcesses: async () => null }],
  ["panes", { panePids: async () => null }],
  ["pane of this session", { panePids: async () => new Map() }],
])("cannot tell without the %s", async (_name, over: Partial<StarterProbe>) => {
  expect(await startedByOwn(ID, tmux, probe(over))).toBeNull();
});

it.skipIf(process.platform === "win32")("tells it of real processes", async () => {
  const child = spawn(process.execPath, ["-e", "setTimeout(() => {}, 30000)"]);
  try {
    const isOwn = await startedByOwn(ID, { tmux: false, term: { pid: process.pid } });
    expect(isOwn?.({ pid: child.pid as number, recordedAtMs: Date.now() })).toBe(true);
    expect(isOwn?.({ pid: process.ppid, recordedAtMs: Date.now() })).toBe(false);
    expect(isOwn?.({ pid: child.pid as number, recordedAtMs: Date.now() - 3_600_000 })).toBe(false);
  } finally {
    child.kill();
  }
});
