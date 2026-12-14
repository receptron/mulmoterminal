// @vitest-environment node
// The pane a permission answer reads and types into (#4027). Only a live tmux pane here is either:
// a replay of recorded output at the current size is not the screen, and with no PTY here, or the
// pane in tmux copy-mode, the digit would not reach claude.
import { afterEach, describe, expect, it, vi } from "vitest";
import { fakePtyEntry } from "../../helpers/fakePtyEntry";

const pane = vi.hoisted(() => ({ inMode: false as boolean | null, styled: "" as string | null, history: [] as number[] }));
vi.mock("../../../server/infra/process/tmux.js", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  tmuxPaneInModeNow: () => pane.inMode,
  tmuxCaptureStyledPane: (_id: string, historyLines: number) => {
    pane.history.push(historyLines);
    return pane.styled;
  },
}));

const { paneTakesKeys, permissionScreenText } = await import("../../../server/session/permissionPane");
const { ptys } = await import("../../../server/session/registry");
const { permissionKeyFor } = await import("../../../server/session/permissionPrompt");

const ID = "11111111-2222-4333-8444-555555555555";
const MENU = " Do you want to proceed?\n ❯ 1. Yes\n   2. No\n";

afterEach(() => {
  ptys.delete(ID);
  Object.assign(pane, { inMode: false, styled: "", history: [] });
});

describe("permissionScreenText", () => {
  it("reads the visible pane, asking tmux for no history", () => {
    ptys.set(ID, fakePtyEntry({ tmux: true }));
    pane.styled = MENU;
    expect(permissionKeyFor(permissionScreenText(ID), true)).toBe("1");
    expect(pane.history).toEqual([0]);
  });

  it("reads nothing where there is no pane to answer: no PTY here, or one not on tmux", () => {
    pane.styled = MENU;
    expect(permissionScreenText(ID)).toBe("");
    ptys.set(ID, fakePtyEntry({ tmux: false, buffer: MENU }));
    expect(permissionScreenText(ID)).toBe("");
    expect(pane.history).toEqual([]);
  });

  it("fails, rather than reading empty, while the pane is in a mode or cannot be asked or read", () => {
    ptys.set(ID, fakePtyEntry({ tmux: true }));
    pane.styled = MENU;
    pane.inMode = true;
    expect(() => permissionScreenText(ID)).toThrow(/tmux mode/);
    pane.inMode = null;
    expect(() => permissionScreenText(ID)).toThrow(/tmux mode/);
    pane.inMode = false;
    pane.styled = null;
    expect(() => permissionScreenText(ID)).toThrow(/could not be read/);
  });
});

describe("paneTakesKeys", () => {
  it("is true only for a live tmux pane out of any mode", () => {
    expect(paneTakesKeys(ID)).toBe(false);
    ptys.set(ID, fakePtyEntry({ tmux: false }));
    expect(paneTakesKeys(ID)).toBe(false);
    ptys.set(ID, fakePtyEntry({ tmux: true }));
    expect(paneTakesKeys(ID)).toBe(true);
    pane.inMode = true;
    expect(paneTakesKeys(ID)).toBe(false);
    pane.inMode = null;
    expect(paneTakesKeys(ID)).toBeNull();
  });
});
