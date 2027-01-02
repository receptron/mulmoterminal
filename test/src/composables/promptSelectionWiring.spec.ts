// The whole path on a real xterm, from a cell's target to the bytes on its socket: which cells get the
// prompt-selection delete is decided by the manager, and a grid cell's target (`devTerminal`) is not the
// single view's, which the rules' own tests cannot see.
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from "vitest";
import { Terminal } from "@xterm/xterm";
import * as conn from "../../../src/composables/useTerminalConnections";
import { FakeWebSocket } from "../../helpers/xtermDouble";

const KEY = "cell-prompt-selection";
const BORDER = "─".repeat(40);
const TMUX_FOR_CLAUDE = "\x1b[?1049h\x1b[?1006h\x1b[?1000h\x1b[?1002h\x1b[?1003h";
const SCREEN = `${TMUX_FOR_CLAUDE}\x1b[H${[BORDER, "❯ The quick brown fox", BORDER].join("\r\n")}\x1b[2;22H`;
const gridTarget = { sessionId: null, cwd: "/x", devTerminal: true, command: null, launcher: null };

beforeAll(() => {
  vi.stubGlobal("matchMedia", () => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} }));
});

beforeEach(() => {
  FakeWebSocket.instances.length = 0;
  vi.stubGlobal("WebSocket", FakeWebSocket);
});

afterEach(() => {
  conn.release(KEY);
  vi.restoreAllMocks();
});

async function backspaceOnSelection(target: Parameters<typeof conn.attach>[1]): Promise<string[]> {
  const wired: { term: Terminal; onKey: (e: KeyboardEvent) => boolean }[] = [];
  vi.spyOn(Terminal.prototype, "attachCustomKeyEventHandler").mockImplementation(function (this: Terminal, onKey) {
    wired.push({ term: this, onKey });
  });
  conn.attach(KEY, target, { onSession: vi.fn(), onCwd: vi.fn() }, document.body.appendChild(document.createElement("div")));
  const [cell] = wired;
  const [socket] = FakeWebSocket.instances;
  if (!cell || !socket) throw new Error("the cell did not open a terminal and a socket");
  await new Promise<void>((resolve) => cell.term.write(SCREEN, resolve));
  cell.term.select(6, 1, 5);
  expect(cell.term.getSelection()).toBe("quick");
  const sentBefore = socket.sent.length;
  cell.onKey(new KeyboardEvent("keydown", { key: "Backspace" }));
  return socket.sent.slice(sentBefore).map((frame) => JSON.parse(frame).data);
}

describe("Backspace on text selected in a cell's input box", () => {
  const reported = ["\x1b[<0;7;2M", "\x1b[<32;11;2M", "\x7f", "\x1b[<0;11;2m"];

  it("is reported from a grid cell running Claude", async () => {
    expect(await backspaceOnSelection(gridTarget)).toEqual(reported);
  });

  it("is reported from the single view", async () => {
    expect(await backspaceOnSelection({ ...gridTarget, devTerminal: false })).toEqual(reported);
  });

  it.each([
    ["a shell", { ...gridTarget, launcher: { shell: true as const } }],
    ["another agent", { ...gridTarget, agent: "codex" as const }],
  ])("is left to xterm in %s", async (_name, target) => {
    expect(await backspaceOnSelection(target)).toEqual([]);
  });
});
