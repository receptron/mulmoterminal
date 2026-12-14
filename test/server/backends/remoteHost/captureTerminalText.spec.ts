// @vitest-environment node
// The screen a permission answer is judged against (#4027): what the terminal SHOWS, not its
// history. A menu scrolled off the top must not read as the screen's last lines, and a render that
// output or a resize overtook must fail rather than read as a screen.
import { afterEach, describe, expect, it, vi } from "vitest";
import { fakePtyEntry } from "../../../helpers/fakePtyEntry";

const captured = vi.hoisted(() => ({ args: [] as number[] }));
vi.mock("../../../../server/infra/process/tmux.js", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  // No tmux: the headless path, which is the one that can lag behind the buffer.
  tmuxCaptureStyledPane: (_id: string, historyLines: number) => {
    captured.args.push(historyLines);
    return null;
  },
}));

const { captureTerminalText } = await import("../../../../server/backends/remoteHost/hostScreens");
const { ptys } = await import("../../../../server/session/registry");
const { permissionKeyFor } = await import("../../../../server/session/permissionPrompt");

const ID = "11111111-2222-4333-8444-555555555555";
const MENU = " Do you want to proceed?\r\n ❯ 1. Yes\r\n   2. No\r\n";

afterEach(() => {
  ptys.delete(ID);
  captured.args = [];
});

describe("captureTerminalText", () => {
  it("reads a menu that is on screen", async () => {
    ptys.set(ID, fakePtyEntry({ buffer: MENU }));
    expect(permissionKeyFor(await captureTerminalText(ID, 1_000_000), true)).toBe("1");
  });

  it("does not read a menu that has scrolled off the top", async () => {
    ptys.set(ID, fakePtyEntry({ buffer: MENU + "\r\n".repeat(30) }));
    expect(await captureTerminalText(ID, 1_000_000)).toBe("");
  });

  it("asks tmux for the visible pane only", async () => {
    ptys.set(ID, fakePtyEntry({ buffer: MENU }));
    await captureTerminalText(ID, 1_000_000);
    expect(captured.args).toEqual([0]);
  });

  // A failed read, not an empty screen: the phone retries a failure, and reads "" as no dialog.
  it("fails when the terminal's output overtook the render", async () => {
    const entry = fakePtyEntry({ buffer: MENU });
    ptys.set(ID, entry);
    const reading = captureTerminalText(ID, 1_000_000);
    entry.buffer += "\r\n❯ ";
    await expect(reading).rejects.toThrow(/changed while it was being read/);
  });

  it("fails when the terminal was resized during the render", async () => {
    const entry = fakePtyEntry({ buffer: MENU + "\r\n".repeat(12) });
    ptys.set(ID, entry);
    const reading = captureTerminalText(ID, 1_000_000);
    Object.assign(entry.term, { rows: 10 });
    await expect(reading).rejects.toThrow(/changed while it was being read/);
  });
});
