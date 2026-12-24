// @vitest-environment node
// The pane a permission answer reads and types into (#4027). Only a live tmux pane here, reached by
// our own client, is either: with no PTY here, our client switched to another session, or keys not
// reaching the pane, the digit would not land on this session's dialog.
import { afterEach, describe, expect, it, vi } from "vitest";
import { fakePty, fakePtyEntry } from "../../helpers/fakePtyEntry";
import type { KeyRoute } from "../../../server/infra/process/tmux-key-route";

const { pid: OUR_CLIENT } = fakePty();
const OPEN: KeyRoute = { pane: { inMode: false, inputOff: false }, clients: [{ pid: OUR_CLIENT, readonly: false, keyTable: "root" }] };
const pane = vi.hoisted(() => ({ route: null as KeyRoute | null, styled: "" as string | null, captures: 0, alone: true, recorded: [] as boolean[] }));
vi.mock("../../../server/infra/process/tmux.js", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  tmuxKeyRouteNow: () => pane.route,
  tmuxAgentPaneAlone: (_id: string, isRecorded: boolean) => {
    pane.recorded.push(isRecorded);
    return pane.alone;
  },
  tmuxKeyRouteAsync: async () => pane.route,
  tmuxCaptureVisiblePaneAsync: async () => {
    pane.captures += 1;
    return pane.styled;
  },
}));

const { agentTakesKeys, paneTakesKeys, permissionScreenText } = await import("../../../server/session/permissionPane");
const { ptys } = await import("../../../server/session/registry");
const { permissionKeyFor } = await import("../../../server/session/permissionPrompt");
const BASH_ASK = { toolName: "Bash", toolInput: { command: "touch x", description: "Run it" } };

const ID = "11111111-2222-4333-8444-555555555555";
const MENU =
  " Bash command\n Run it\n╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌\n touch x\n╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌\n Do you want to proceed?\n ❯ 1. Yes\n   2. No\n";

afterEach(() => {
  ptys.delete(ID);
  Object.assign(pane, { route: OPEN, styled: "", captures: 0, alone: true, recorded: [] });
});
pane.route = OPEN;

describe("agentTakesKeys", () => {
  it("is for a terminal that takes keys and whose agent is alone in it, and never when tmux cannot say", () => {
    expect(agentTakesKeys(ID)).toBe(false);
    ptys.set(ID, fakePtyEntry({ tmux: true, recordsExit: true }));
    expect(agentTakesKeys(ID)).toBe(true);
    pane.alone = false;
    expect(agentTakesKeys(ID)).toBe(false);
    pane.alone = true;
    const refused: KeyRoute[] = [
      { ...OPEN, pane: { inMode: true, inputOff: false } },
      { ...OPEN, pane: null },
      { ...OPEN, clients: null },
    ];
    refused.forEach((route) => {
      pane.route = route;
      expect(agentTakesKeys(ID), JSON.stringify(route)).toBe(false);
    });
    expect(pane.recorded).toEqual([true, true]);
  });
  it("says whether the agent's own pane can be told from another", () => {
    ptys.set(ID, fakePtyEntry({ tmux: true }));
    agentTakesKeys(ID);
    expect(pane.recorded).toEqual([false]);
  });
});

describe("permissionScreenText", () => {
  it("reads the visible pane", async () => {
    ptys.set(ID, fakePtyEntry({ tmux: true }));
    pane.styled = MENU;
    expect(permissionKeyFor(await permissionScreenText(ID), true, BASH_ASK)).toBe("1");
  });

  // The capture carries styling, and the caret need not be on Yes: the digit comes from the row
  // asked for, read from the styled screen as text.
  it("reads a styled capture with the caret on No, and answers either way", async () => {
    ptys.set(ID, fakePtyEntry({ tmux: true }));
    pane.styled = MENU.replace(" ❯ 1. Yes\n   2. No", "   1. Yes\n \x1b[36m›\x1b[0m 2. No");
    expect(pane.styled).toContain("\x1b[36m");
    const screen = await permissionScreenText(ID);
    expect([true, false].map((allow) => permissionKeyFor(screen, allow, BASH_ASK))).toEqual(["1", "2"]);
  });

  it("reads nothing where there is no pane to answer: no PTY here, one not on tmux, or our client elsewhere", async () => {
    pane.styled = MENU;
    expect(await permissionScreenText(ID)).toBe("");
    ptys.set(ID, fakePtyEntry({ tmux: false, buffer: MENU }));
    expect(await permissionScreenText(ID)).toBe("");
    ptys.set(ID, fakePtyEntry({ tmux: true }));
    pane.route = { ...OPEN, clients: [{ pid: OUR_CLIENT + 1, readonly: false, keyTable: "root" }] };
    expect(await permissionScreenText(ID)).toBe("");
    expect(pane.captures).toBe(0);
  });

  it("fails, rather than reading empty, while keys cannot reach the pane or it cannot be read", async () => {
    ptys.set(ID, fakePtyEntry({ tmux: true }));
    pane.styled = MENU;
    const unreachable: KeyRoute[] = [
      { ...OPEN, pane: { inMode: true, inputOff: false } },
      { ...OPEN, pane: { inMode: false, inputOff: true } },
      { ...OPEN, clients: [{ pid: OUR_CLIENT, readonly: true, keyTable: "root" }] },
      { ...OPEN, clients: [{ pid: OUR_CLIENT, readonly: false, keyTable: "prefix" }] },
      { ...OPEN, pane: null },
      { ...OPEN, clients: null },
    ];
    await unreachable.reduce(async (previous, route) => {
      await previous;
      pane.route = route;
      await expect(permissionScreenText(ID)).rejects.toThrow(/cannot reach/);
    }, Promise.resolve());
    pane.route = OPEN;
    pane.styled = null;
    await expect(permissionScreenText(ID)).rejects.toThrow(/could not be read/);
  });
});

describe("paneTakesKeys", () => {
  it("is true only for a live tmux pane our writable client reaches", () => {
    expect(paneTakesKeys(ID)).toBe(false);
    ptys.set(ID, fakePtyEntry({ tmux: false }));
    expect(paneTakesKeys(ID)).toBe(false);
    ptys.set(ID, fakePtyEntry({ tmux: true }));
    expect(paneTakesKeys(ID)).toBe(true);
    pane.route = { ...OPEN, pane: { inMode: false, inputOff: true } };
    expect(paneTakesKeys(ID)).toBe(false);
    pane.route = { ...OPEN, clients: null };
    expect(paneTakesKeys(ID)).toBeNull();
  });
});
