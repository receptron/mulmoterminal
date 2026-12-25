// @vitest-environment node
// What tmux, or psmux, says of one session: that it is there, that it is not, or nothing that can be gone by.
import { beforeEach, describe, expect, it, vi } from "vitest";

const world = vi.hoisted(() => ({ isPsmux: false, status: 0 as number | null, stdout: "", stderr: "" }));
const captured = (args: readonly string[]) => {
  if (args[0] === "-V") return { status: 0, stdout: world.isPsmux ? "tmux 3.4.0\npsmux 3.4.0 (20aa1d7)\n" : "tmux 3.4\n", stderr: "" };
  const { status, stdout, stderr } = world;
  return { status, stdout, stderr };
};
vi.mock("../../../../server/infra/process/spawnCapture.js", () => ({
  spawnCapture: (_bin: string, args: string[]) => captured(args),
  spawnCaptureAsync: async (_bin: string, args: string[]) => captured(args),
}));

const ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1";
const load = async (answer: Partial<typeof world>) => {
  Object.assign(world, answer);
  const tmux = await import("../../../../server/infra/process/tmux.js");
  tmux.tmuxAvailable();
  return tmux;
};
beforeEach(() => {
  vi.resetModules();
  Object.assign(world, { isPsmux: false, status: 0, stdout: "", stderr: "" });
});

describe("tmuxSessionIsAlive", () => {
  it.each([
    ["one that is there", { status: 0 }, true],
    ["one that is not", { status: 1, stderr: "can't find session: mt-x" }, false],
    ["no server", { status: 1, stderr: "no server running on /tmp/x" }, false],
    ["no socket", { status: 1, stderr: "error connecting to /tmp/x (No such file or directory)" }, false],
    ["a socket it may not open", { status: 1, stderr: "error connecting to /tmp/x (Permission denied)" }, null],
    ["a socket that refuses", { status: 1, stderr: "error connecting to /tmp/x (Connection refused)" }, null],
    ["a call that took too long", { status: null }, null],
    ["a client that could not run", { status: 127, stderr: "error while loading shared libraries" }, null],
    ["psmux, which has no words for one that is not", { isPsmux: true, status: 1 }, false],
    ["psmux that took too long", { isPsmux: true, status: null }, null],
  ])("reads %s", async (_what, answer, isAlive) => {
    const { tmuxHasSession, tmuxSessionIsAlive } = await load(answer);
    expect([tmuxSessionIsAlive(ID), tmuxHasSession(ID)]).toEqual([isAlive, isAlive === true]);
  });
});

describe("tmuxSessionsMadeAt", () => {
  it.each([
    ["each of ours, in ms", { stdout: `mt-${ID} 1798231322\nother 5\n` }, [[ID, 1798231322000]]],
    ["none without a server", { status: 1, stderr: "no server running on /tmp/x" }, []],
    ["none with psmux", { isPsmux: true, stdout: `mt-${ID} 1798231322\n` }, []],
    ["none where no tmux is installed", { status: null, stderr: "spawn tmux ENOENT" }, []],
    ["nothing when it did not answer", { status: null }, null],
  ])("says %s", async (_what, answer, expected) => {
    await load(answer);
    const { tmuxSessionsMadeAt } = await import("../../../../server/infra/process/tmux-sessions-made.js");
    const made = await tmuxSessionsMadeAt();
    expect(made && [...made]).toEqual(expected);
  });
});
