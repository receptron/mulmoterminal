// @vitest-environment node
// The check beside a write that is for good (#4329): the agent's own pane, asked of tmux at that moment.
import { afterAll, beforeEach, expect, it, vi } from "vitest";
import { takeScratchHome } from "../../../support/scratchHome.js";
import type { Captured } from "../../../../server/infra/process/spawnCapture.js";

const which = vi.hoisted(() => ({ version: "tmux 3.5" }));
const reply = vi.hoisted(() => ({ now: { status: 0, stdout: "", stderr: "" } as Captured, args: [] as string[] }));
vi.mock("../../../../server/infra/process/spawnCapture.js", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  spawnCapture: (_file: string, args: string[]): Captured => {
    if (args[0] === "-V") return { status: 0, stdout: which.version, stderr: "" };
    reply.args = args;
    return reply.now;
  },
}));
const scratch = takeScratchHome("mt-tmux-holds-");
afterAll(() => scratch.release());

const ID = "11111111-2222-4333-8444-555555555555";
const freshTmux = async (version: string) => {
  which.version = version;
  vi.resetModules();
  const tmux = await import("../../../../server/infra/process/tmux.js");
  tmux.tmuxAvailable();
  return (await import("../../../../server/infra/process/tmux-agent-held.js")).tmuxHoldsAgentNow;
};
beforeEach(() => (reply.args = []));

it.each([
  ["the agent's pane alone", { status: 0, stdout: "1\n" }, true],
  ["the agent's pane beside a shell", { status: 0, stdout: "0\n1\n" }, true],
  ["a shell left where the agent has ended", { status: 0, stdout: "0\n" }, false],
  ["no such session", { status: 1, stdout: "" }, false],
  ["a tmux that did not answer in time", { status: null, stdout: "1\n" }, false],
])("reads %s", async (_what, answer, holds) => {
  const holdsAgentNow = await freshTmux("tmux 3.5");
  reply.now = { ...answer, stderr: "" };
  expect(holdsAgentNow(ID)).toBe(holds);
  // Every window of that session and of no other.
  expect(reply.args).toEqual(expect.arrayContaining(["list-panes", "-s", "-t", `=mt-${ID}:`]));
});

it("asks psmux whether it has the session, for it does not say whose a pane is", async () => {
  const holdsAgentNow = await freshTmux("tmux 3.4\npsmux 3.4.0 (abc)\n");
  reply.now = { status: 0, stdout: "", stderr: "" };
  expect(holdsAgentNow(ID)).toBe(true);
  expect(reply.args).toContain("has-session");
  reply.now = { status: 1, stdout: "", stderr: "" };
  expect(holdsAgentNow(ID)).toBe(false);
});
