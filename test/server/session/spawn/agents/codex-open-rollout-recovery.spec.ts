// @vitest-environment node
// The walk from a session to the rollout its processes hold open (#3283), with the three listings
// injected: which pids are asked about, and that a listing nobody could take attributes nothing.
import { posix } from "node:path";
import { describe, it, expect, vi } from "vitest";
import { findOpenCodexRollout, findRolloutOfAgentPane, type OpenRolloutProbe } from "../../../../../server/session/spawn/agents/codex-open-rollout-recovery.js";

const listPanePids = vi.hoisted(() => vi.fn(async () => new Map<string, number[]>()));
vi.mock("../../../../../server/infra/process/tmux.js", () => ({ tmuxPanePidsBySessionAsync: listPanePids, tmuxHasSessionAsync: vi.fn() }));

const SID = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeee01";
const ROOT = "/home/.codex/sessions";
const ROLLOUT = `${ROOT}/2026/11/05/rollout-2026-11-05T22-40-08-01a1ad94-4239-70c3-aff1-e7bf4f66d5b5.jsonl`;

// pane 100 -> shell 101 -> codex 102; an unrelated process 200 under pid 1.
const ROWS = [
  { pid: 101, ppid: 100, cpuSeconds: 0 },
  { pid: 102, ppid: 101, cpuSeconds: 0 },
  { pid: 200, ppid: 1, cpuSeconds: 0 },
];

const probeWith = (overrides: Partial<OpenRolloutProbe> = {}): OpenRolloutProbe => ({
  listPanePids: async () => new Map([[SID, [100]]]),
  isUnlistedThere: async () => false,
  listProcesses: async () => ROWS,
  openFiles: async () => ["/dev/ttys004", ROLLOUT],
  paths: posix,
  canonical: (dir) => dir,
  ...overrides,
});

describe("findOpenCodexRollout", () => {
  it("asks lsof about the pane and everything under it, and nothing else", async () => {
    const openFiles = vi.fn<OpenRolloutProbe["openFiles"]>(async () => [ROLLOUT]);
    expect(await findOpenCodexRollout(SID, ROOT, new Set(), probeWith({ openFiles }))).toBe(ROLLOUT);
    expect([...(openFiles.mock.calls[0]?.[0] ?? [])].sort()).toEqual([100, 101, 102]);
  });

  it("covers every pane of a split session", async () => {
    const openFiles = vi.fn<OpenRolloutProbe["openFiles"]>(async () => [ROLLOUT]);
    await findOpenCodexRollout(SID, ROOT, new Set(), probeWith({ listPanePids: async () => new Map([[SID, [100, 200]]]), openFiles }));
    expect([...(openFiles.mock.calls[0]?.[0] ?? [])].sort()).toEqual([100, 101, 102, 200]);
  });

  it("returns nothing for a session tmux does not list", async () => {
    const openFiles = vi.fn<OpenRolloutProbe["openFiles"]>(async () => [ROLLOUT]);
    expect(await findOpenCodexRollout(SID, ROOT, new Set(), probeWith({ listPanePids: async () => new Map(), openFiles }))).toBeNull();
    expect(openFiles).not.toHaveBeenCalled();
  });

  it.each([
    ["tmux", { listPanePids: async () => null }],
    ["ps", { listProcesses: async () => null }],
    ["lsof", { openFiles: async () => null }],
  ] satisfies [string, Partial<OpenRolloutProbe>][])("returns nothing when %s cannot answer", async (_name, override) => {
    expect(await findOpenCodexRollout(SID, ROOT, new Set(), probeWith(override))).toBeNull();
  });

  it("refuses a rollout another cell claimed", async () => {
    expect(await findOpenCodexRollout(SID, ROOT, new Set([ROLLOUT]), probeWith())).toBeNull();
  });

  it("compares against the resolved root lsof prints", async () => {
    const probe = probeWith({ canonical: () => "/private/home/.codex/sessions", openFiles: async () => [ROLLOUT.replace("/home", "/private/home")] });
    expect(await findOpenCodexRollout(SID, ROOT, new Set(), probe)).toBe(ROLLOUT);
  });

  it("refuses one under a root that leads elsewhere by the time of the answer", async () => {
    let leadsTo = "/private/a";
    const openFiles = async () => {
      leadsTo = "/private/b";
      return [ROLLOUT.replace(ROOT, "/private/a")];
    };
    expect(await findOpenCodexRollout(SID, ROOT, new Set(), probeWith({ canonical: () => leadsTo, openFiles }))).toBeNull();
  });
});

describe("findRolloutOfAgentPane", () => {
  it.skipIf(process.platform === "win32")("asks tmux for the agents' own panes, where opening a session again asks for all of them", async () => {
    await findRolloutOfAgentPane(SID, ROOT, new Set());
    expect(listPanePids).toHaveBeenLastCalledWith(true);
    await findOpenCodexRollout(SID, ROOT, new Set());
    expect(listPanePids).toHaveBeenLastCalledWith();
  });

  it("finds what is open under the pane", async () => {
    expect(await findRolloutOfAgentPane(SID, ROOT, new Set(), probeWith())).toBe(ROLLOUT);
  });

  it("tells an agent's pane that is gone from a tmux that did not answer", async () => {
    expect(await findRolloutOfAgentPane(SID, ROOT, new Set(), probeWith({ listPanePids: async () => new Map() }))).toBeUndefined();
    expect(await findRolloutOfAgentPane(SID, ROOT, new Set(), probeWith({ listPanePids: async () => null }))).toBeNull();
  });
});
