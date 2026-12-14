// @vitest-environment node
// Whether a key through our tmux client reaches the pane (#4027): the probes at the process boundary,
// and the rule that reads them. Every state tmux does not report plainly counts as "cannot say".
import { describe, expect, it, vi } from "vitest";
import { keysReachPane, parseClients, parsePaneInput } from "../../../../server/infra/process/tmux-key-route";

const spawned = vi.hoisted(() => ({ sync: [] as { args: string[]; timeoutMs: number | undefined }[], async: [] as string[][] }));
vi.mock("../../../../server/infra/process/spawnCapture.js", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  spawnCapture: (_file: string, args: string[], options: { timeoutMs?: number } = {}) => {
    spawned.sync.push({ args, timeoutMs: options.timeoutMs });
    return { status: 0, stdout: "", stderr: "" };
  },
  spawnCaptureAsync: async (_file: string, args: string[]) => {
    spawned.async.push(args);
    return { status: 0, stdout: "", stderr: "" };
  },
}));

const { tmuxCaptureVisiblePaneAsync, tmuxKeyRouteAsync, tmuxKeyRouteNow } = await import("../../../../server/infra/process/tmux");
const ID = "11111111-2222-4333-8444-555555555555";

// Each probe must name the exact pane or session: `=mt-<id>:` is the pane, `=mt-<id>` the session.
const targetOf = (args: readonly string[]): string | undefined => args[args.indexOf("-t") + 1];
const PANE_TARGET = `=mt-${ID}:`;
const SESSION_TARGET = `=mt-${ID}`;

describe("the tmux probes", () => {
  it("asks the exact pane and session synchronously, each with a short bound", () => {
    spawned.sync = [];
    tmuxKeyRouteNow(ID);
    const pane = spawned.sync.find(({ args }) => args.includes("display-message"));
    const clients = spawned.sync.find(({ args }) => args.includes("list-clients"));
    expect(pane && targetOf(pane.args)).toBe(PANE_TARGET);
    expect(pane?.args).toContain("#{pane_in_mode}|#{pane_input_off}");
    expect(clients && targetOf(clients.args)).toBe(SESSION_TARGET);
    expect(clients?.args).toContain("#{client_pid}|#{client_readonly}");
    expect([pane?.timeoutMs, clients?.timeoutMs].every((ms) => ms !== undefined && ms <= 1000)).toBe(true);
  });

  it("reads without blocking: the same probes, and the visible pane with no history", async () => {
    spawned.sync = [];
    spawned.async = [];
    await tmuxKeyRouteAsync(ID);
    await tmuxCaptureVisiblePaneAsync(ID);
    expect(spawned.sync).toEqual([]);
    const pane = spawned.async.find((args) => args.includes("display-message"));
    const clients = spawned.async.find((args) => args.includes("list-clients"));
    const capture = spawned.async.find((args) => args.includes("capture-pane"));
    expect(pane && targetOf(pane)).toBe(PANE_TARGET);
    expect(pane).toContain("#{pane_in_mode}|#{pane_input_off}");
    expect(clients && targetOf(clients)).toBe(SESSION_TARGET);
    expect(capture && targetOf(capture)).toBe(PANE_TARGET);
    expect(capture).not.toContain("-S");
  });
});

describe("parsePaneInput", () => {
  it("reads the mode count and the input flag, and nothing else", () => {
    expect(parsePaneInput("0|0\n")).toEqual({ inMode: false, inputOff: false });
    expect(parsePaneInput("1|0")).toEqual({ inMode: true, inputOff: false });
    expect(parsePaneInput("0|1")).toEqual({ inMode: false, inputOff: true });
    ["", "0", "0|", "x|0", "0|x"].forEach((stdout) => expect(parsePaneInput(stdout), stdout).toBeNull());
  });
});

describe("parseClients", () => {
  it("reads one client a line; an unreadable read-only flag counts as read-only", () => {
    expect(parseClients("29421|0\n301|1\n\nabc|0\n0|0\n77|\n")).toEqual([
      { pid: 29421, readonly: false },
      { pid: 301, readonly: true },
      { pid: 77, readonly: true },
    ]);
    expect(parseClients("")).toEqual([]);
  });
});

describe("keysReachPane", () => {
  const PANE = { inMode: false, inputOff: false };
  const OURS = { pid: 1, readonly: false };

  it("is true only for our writable client on a pane in no mode with input on", () => {
    expect(keysReachPane({ pane: PANE, clients: [OURS] }, 1)).toBe(true);
    expect(keysReachPane({ pane: PANE, clients: [{ pid: 2, readonly: false }, OURS] }, 1)).toBe(true);
  });

  it("is false for a client elsewhere or read-only, and a pane in a mode or with input off", () => {
    expect(keysReachPane({ pane: PANE, clients: [{ pid: 2, readonly: false }] }, 1)).toBe(false);
    expect(keysReachPane({ pane: PANE, clients: [{ ...OURS, readonly: true }] }, 1)).toBe(false);
    expect(keysReachPane({ pane: { ...PANE, inMode: true }, clients: [OURS] }, 1)).toBe(false);
    expect(keysReachPane({ pane: { ...PANE, inputOff: true }, clients: [OURS] }, 1)).toBe(false);
  });

  it("cannot say when either probe went unanswered", () => {
    expect(keysReachPane({ pane: null, clients: [OURS] }, 1)).toBeNull();
    expect(keysReachPane({ pane: PANE, clients: null }, 1)).toBeNull();
  });
});
