// @vitest-environment node
// An Enter typed over an agent's startup screen may have gone to a popup: the host types only once the screen is gone.
import { beforeEach, expect, it, vi } from "vitest";

const said = vi.hoisted(() => ({ byName: true, asksTrust: true }));
vi.mock("../../../server/infra/process/tmux.js", async (original) => ({
  ...(await original<object>()),
  tmuxIsPsmux: () => !said.byName,
  tmuxClearStartupMark: async () => undefined,
}));
vi.mock("../../../server/agents/antigravity/antigravity-trust.js", () => ({ antigravityMayAskTrust: () => said.asksTrust }));
const { mayBeAtStartup } = await import("../../../server/session/startup-over.js");
const { isEnteredAtStartup, noteAgentHook, noteAgentStarted } = await import("../../../server/session/agent-startup.js");
const { noteInput } = await import("../../../server/session/write-to-session.js");
const { ptys } = await import("../../../server/session/registry.js");

const ID = "11111111-2222-4333-8444-555555555563";
const INPUT_BOX = "Welcome\n\n❯ \n  ? for shortcuts";
const TRUST = "Do you trust this folder?\n❯ 1. Yes, proceed\n  2. No, exit";
const runs = (agent: "claude" | "antigravity"): void => void ptys.set(ID, { agent, cwd: "/p", tmux: true } as unknown as Parameters<typeof ptys.set>[1]);
const asks = (screen: string | null | Error) =>
  mayBeAtStartup(ID, async () => {
    if (screen instanceof Error) throw screen;
    return screen;
  });

beforeEach(() => {
  Object.assign(said, { byName: true, asksTrust: true });
  runs("claude");
  noteAgentStarted(ID, false, true);
});

it("may be there until the user typed an Enter, whatever the screen shows", async () => {
  expect(await asks(INPUT_BOX)).toBe(true);
});

it.each([
  ["the trust question is still shown", TRUST, true],
  ["the screen cannot be read", null, true],
  ["reading it fails", new Error("no tmux"), true],
  ["the input box is shown", INPUT_BOX, false],
])("after an Enter, when %s", async (_when, screen, expected) => {
  noteInput(ID, "\r");
  expect(await asks(screen)).toBe(expected);
  expect(isEnteredAtStartup(ID)).toBe(expected);
});

it("holds a session whose client was lost after that Enter, for the one that attaches next", async () => {
  noteInput(ID, "\r");
  ptys.delete(ID);
  expect(await asks(INPUT_BOX)).toBe(true);
  expect(isEnteredAtStartup(ID)).toBe(true);
});

it("does not let a client go by the screen read for the one before it", async () => {
  noteInput(ID, "\r");
  const swapped = mayBeAtStartup(ID, async () => {
    runs("claude");
    return INPUT_BOX;
  });
  expect(await swapped).toBe(true);
  expect(isEnteredAtStartup(ID)).toBe(true);
});

it("goes by its settings for Antigravity, whose question reads like its input box", async () => {
  runs("antigravity");
  noteInput(ID, "\r");
  expect(await asks("> Yes, I trust this folder\n  No, exit")).toBe(true);
  said.asksTrust = false;
  expect(await asks(TRUST)).toBe(false);
});

it("is over with the first hook, and where the text goes the way the Enter went", async () => {
  noteInput(ID, "\r");
  said.byName = false;
  expect(await asks(TRUST)).toBe(false);
  noteAgentStarted(ID, false, true);
  said.byName = true;
  noteInput(ID, "\r");
  noteAgentHook(ID);
  expect(await asks(TRUST)).toBe(false);
});
