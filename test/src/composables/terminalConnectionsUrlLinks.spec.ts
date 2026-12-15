import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// Every terminal the connections build gets the plain-URL links, wrapped-URL provider first (#4062).
// The order itself is pinned by registerUrlLinks' own spec; this pins that building a terminal calls it.
const { termState: mockTermState, keyState: mockKeyState } = await vi.hoisted(async () => (await import("../../helpers/xtermDouble")).createXtermState());
const registerUrlLinks = vi.hoisted(() => vi.fn());

vi.mock("@xterm/xterm", async () => (await import("../../helpers/xtermDouble")).xtermModule(mockTermState, mockKeyState));
vi.mock("@xterm/addon-fit", async () => (await import("../../helpers/xtermDouble")).fitAddonModule());
vi.mock("@xterm/addon-web-links", async () => (await import("../../helpers/xtermDouble")).webLinksAddonModule());
vi.mock("@xterm/addon-clipboard", async () => (await import("../../helpers/xtermDouble")).clipboardAddonModule());
vi.mock("@xterm/xterm/css/xterm.css", () => ({}));
vi.mock("../../../src/composables/terminalUrlLinkProvider", () => ({ registerUrlLinks }));

import * as conn from "../../../src/composables/useTerminalConnections";
import { FakeWebSocket } from "../../helpers/xtermDouble";

const target = { sessionId: null, cwd: "/typed", devTerminal: false, command: null, launcher: null };

describe("building a terminal", () => {
  beforeEach(() => {
    FakeWebSocket.instances.length = 0;
    globalThis.WebSocket = FakeWebSocket as unknown as typeof WebSocket;
    registerUrlLinks.mockClear();
  });
  afterEach(() => {
    conn.release("cell-url-links");
  });

  it("registers its URL links once, on the terminal it builds", () => {
    conn.attach("cell-url-links", target, { onSession: vi.fn(), onCwd: vi.fn() }, document.createElement("div"));
    expect(registerUrlLinks).toHaveBeenCalledTimes(1);
    // The double's constructor records the options object of the terminal it built: the same object
    // on the argument means it is that terminal, not another.
    expect((registerUrlLinks.mock.calls[0]?.[0] as { options: unknown } | undefined)?.options).toBe(mockTermState.options);
  });
});
