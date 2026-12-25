// @vitest-environment node
import { afterAll, expect, it, vi } from "vitest";
import { takeScratchHome } from "../../../support/scratchHome.js";
import type { Captured } from "../../../../server/infra/process/spawnCapture.js";

const which = vi.hoisted(() => ({ version: "tmux 3.5" }));
const reply = vi.hoisted(() => ({ now: { status: 0, stdout: "", stderr: "" } as Captured, args: [] as string[] }));
vi.mock("../../../../server/infra/process/spawnCapture.js", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  spawnCapture: (_file: string, [first]: string[]): Captured => ({ status: first === "-V" ? 0 : 1, stdout: which.version, stderr: "" }),
  spawnCaptureAsync: async (_file: string, args: string[]) => {
    reply.args = args;
    return reply.now;
  },
}));
// The settings of a tmux that is found are written to the home.
const scratch = takeScratchHome("mt-tmux-held-");
afterAll(() => scratch.release());
const { tmuxAgentDirs, tmuxAgentsHeld, tmuxHeldIfInstalled, tmuxPanePidsBySessionAsync } = await import("../../../../server/infra/process/tmux.js");
const { spawnCaptureAsync } = await vi.importActual<typeof import("../../../../server/infra/process/spawnCapture.js")>(
  "../../../../server/infra/process/spawnCapture.js",
);

const ID = "11111111-2222-4333-8444-555555555555";
// Written out, for what each part asks is the whole of it: a pane that lives, and that the recorder started for this session.
const LIVE_AND_RECORDED = "#{&&:#{==:#{pane_dead},0},#{m:*mulmoterminal-exit-recorder*#{session_name}*,#{pane_start_command}}}";
const heldWhen = (answer: Captured): Promise<string[] | null> => {
  reply.now = answer;
  return tmuxHeldIfInstalled();
};

it("lists what tmux holds, and says nothing for a tmux that did not answer", async () => {
  expect(await heldWhen({ status: 0, stdout: `mt-${ID}\n`, stderr: "" })).toEqual([ID]);
  expect(await heldWhen({ status: 1, stdout: "", stderr: "protocol version mismatch" })).toBeNull();
  expect(await heldWhen({ status: 1, stdout: "", stderr: "spawn tmux EACCES" })).toBeNull();
});

it("holds none where tmux is not installed, in the words of the real spawn", async () => {
  const missing = await spawnCaptureAsync("no-such-tmux-here", []);
  expect(await heldWhen({ ...missing, stderr: missing.stderr.replace("no-such-tmux-here", "tmux") })).toEqual([]);
});

it("counts a session's agent by its own pane, and not a shell left beside where it was", async () => {
  // One line for each pane, empty for one that is no agent's.
  reply.now = { status: 0, stdout: `\nmt-${ID}\n\n`, stderr: "" };
  expect(await tmuxAgentsHeld()).toEqual([ID]);
  expect(reply.args.slice(-4, -1)).toEqual(["list-panes", "-a", "-F"]);
  expect(reply.args.at(-1)).toBe(`#{?${LIVE_AND_RECORDED},#{session_name},}`);
  reply.now = { status: 1, stdout: "", stderr: "protocol version mismatch" };
  expect(await tmuxAgentsHeld()).toBeNull();
});

it("names the process of an agent's own pane, and not of a shell beside it", async () => {
  reply.now = { status: 0, stdout: `\n41 mt-${ID}\n\n`, stderr: "" };
  expect(await tmuxPanePidsBySessionAsync(true)).toEqual(new Map([[ID, [41]]]));
  expect(reply.args.at(-1)).toBe(`#{?${LIVE_AND_RECORDED},#{pane_pid} #{session_name},}`);
  reply.now = { status: 1, stdout: "", stderr: "protocol version mismatch" };
  expect(await tmuxPanePidsBySessionAsync(true)).toBeNull();
});

it("says where each agent is known to be, and nothing for a tmux that did not answer", async () => {
  reply.now = { status: 0, stdout: `\nmt-${ID}\t/wt/a, b\t\t/elsewhere\n`, stderr: "" };
  expect(await tmuxAgentDirs()).toEqual(new Map([[ID, ["/wt/a, b", "/elsewhere"]]]));
  expect(reply.args.slice(-4, -1)).toEqual(["list-panes", "-a", "-F"]);
  // The session's path alone would not do: attaching to it from another directory changes that.
  expect(reply.args.at(-1)).toBe(`#{?${LIVE_AND_RECORDED},#{session_name}\t#{pane_start_path}\t#{pane_current_path}\t#{session_path},}`);
  reply.now = { status: 1, stdout: "", stderr: "protocol version mismatch" };
  expect(await tmuxAgentDirs()).toBeNull();
  reply.now = { status: 1, stdout: "", stderr: "spawn tmux ENOENT" };
  expect(await tmuxAgentDirs()).toEqual(new Map());
});

it.each([
  ["a tab", `mt-${ID}\t/wt/a\tb\t/wt/a\tb\t/wt/a\tb\n`],
  ["a line break", `mt-${ID}\t/wt/a\nb\t/wt/a\nb\t/wt/a\nb\n`],
])("says nothing rather than something wrong when a directory has %s in its name", async (_what, stdout) => {
  reply.now = { status: 0, stdout, stderr: "" };
  expect(await tmuxAgentDirs()).toBeNull();
});

it("asks psmux by its sessions, also as the first thing that asks for tmux at all", async () => {
  which.version = "tmux 3.4\npsmux 3.4.0 (abc)\n";
  vi.resetModules();
  const fresh = await import("../../../../server/infra/process/tmux.js");
  reply.now = { status: 0, stdout: `mt-${ID}\n`, stderr: "" };
  expect(await fresh.tmuxAgentsHeld()).toEqual([ID]);
  expect(reply.args).toContain("list-sessions");
  expect(await fresh.tmuxAgentDirs()).toEqual(new Map([[ID, []]]));
  reply.now = { status: 1, stdout: "", stderr: "no answer" };
  expect(await fresh.tmuxAgentDirs()).toBeNull();
});
