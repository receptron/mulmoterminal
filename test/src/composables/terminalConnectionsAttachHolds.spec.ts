// A slot can carry two holds on the focus its next attach takes: its own, and its cell's (#4239).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { termState: mockTermState, keyState: mockKeyState } = await vi.hoisted(async () => (await import("../../helpers/xtermDouble")).createXtermState());

vi.mock("@xterm/xterm", async () => (await import("../../helpers/xtermDouble")).xtermModule(mockTermState, mockKeyState));
vi.mock("@xterm/addon-fit", async () => (await import("../../helpers/xtermDouble")).fitAddonModule());
vi.mock("@xterm/addon-web-links", async () => (await import("../../helpers/xtermDouble")).webLinksAddonModule());
vi.mock("@xterm/addon-clipboard", async () => (await import("../../helpers/xtermDouble")).clipboardAddonModule());
vi.mock("@xterm/xterm/css/xterm.css", () => ({}));

const { Terminal } = await import("@xterm/xterm");
import * as conn from "../../../src/composables/useTerminalConnections";
import { holdUntilFirstAttach } from "../../../src/composables/sortEntrantFocus";
import { FakeWebSocket } from "../../helpers/xtermDouble";

const target = (sessionId: string | null) => ({ sessionId, cwd: "/typed", devTerminal: false, command: null, launcher: null });

describe("the two holds on an attach", () => {
  beforeEach(() => {
    FakeWebSocket.instances.length = 0;
    globalThis.WebSocket = FakeWebSocket as unknown as typeof WebSocket;
  });
  afterEach(() => {
    vi.restoreAllMocks();
    conn.release("cell-both");
  });

  it("uses up both holds a slot can have at once, so its next attach focuses", async () => {
    const focus = vi.spyOn(Terminal.prototype, "focus");
    const tile = document.body.appendChild(document.createElement("div"));
    tile.dataset.uid = "91";
    const inUse = document.body.appendChild(document.createElement("input"));
    inUse.focus();
    conn.holdFocusOnNextAttach("cell-both");
    holdUntilFirstAttach(91);
    conn.attach("cell-both", target(null), {}, tile);
    expect(focus).not.toHaveBeenCalled();
    conn.attach("cell-both", target(null), {}, tile);
    expect(focus).toHaveBeenCalledTimes(1);
    tile.remove();
    inUse.remove();
  });
});
