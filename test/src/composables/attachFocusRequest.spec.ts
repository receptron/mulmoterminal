// #4097: a focus asked for before a terminal attaches, with the real attach. The holds it overrides are
// the sort's waiting hold (sortEntrantFocus) and the unrevealed-cell hold (#4046).
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import * as conn from "../../../src/composables/useTerminalConnections";
import { holdUntilFirstAttach } from "../../../src/composables/sortEntrantFocus";
import { FakeWebSocket } from "../../helpers/xtermDouble";

// The shared xterm doubles; hoisted, as in useTerminalConnections.spec.
const { termState: mockTermState, keyState: mockKeyState } = await vi.hoisted(async () => (await import("../../helpers/xtermDouble")).createXtermState());
vi.mock("@xterm/xterm", async () => (await import("../../helpers/xtermDouble")).xtermModule(mockTermState, mockKeyState));
vi.mock("@xterm/addon-fit", async () => (await import("../../helpers/xtermDouble")).fitAddonModule());
vi.mock("@xterm/addon-web-links", async () => (await import("../../helpers/xtermDouble")).webLinksAddonModule());
vi.mock("@xterm/addon-clipboard", async () => (await import("../../helpers/xtermDouble")).clipboardAddonModule());
vi.mock("@xterm/xterm/css/xterm.css", () => ({}));

const target = (sessionId: string | null) => ({ sessionId, cwd: "/typed", devTerminal: false, command: null, launcher: null });

describe("attachFocusRequest — a focus asked for before the attach", () => {
  beforeEach(() => {
    FakeWebSocket.instances.length = 0;
    vi.stubGlobal("WebSocket", FakeWebSocket);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    conn.release("cell-held");
    conn.release("cell-plain");
  });

  const tileHost = (uid: number): HTMLElement => {
    const tile = document.createElement("div");
    tile.dataset.uid = String(uid);
    const el = document.createElement("div");
    tile.appendChild(el);
    return el;
  };
  const afterThisTask = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

  it("lets a focus asked for before the attach win over both holds, and uses all three up", async () => {
    const { Terminal } = await import("@xterm/xterm");
    const focus = vi.spyOn(Terminal.prototype, "focus");
    holdUntilFirstAttach(9);
    conn.holdFocusOnNextAttach("cell-held");
    conn.focus("cell-held");
    conn.attach("cell-held", target(null), {}, tileHost(9));
    expect(focus).toHaveBeenCalledTimes(1);
    // Nothing is left over: a plain reattach of the same tile focuses.
    conn.attach("cell-held", target(null), {}, tileHost(9));
    expect(focus).toHaveBeenCalledTimes(2);
    // And the request is gone: a re-armed hold holds the next attach.
    holdUntilFirstAttach(9);
    conn.attach("cell-held", target(null), {}, tileHost(9));
    expect(focus).toHaveBeenCalledTimes(2);
  });

  // Opening the palette after the jump moves the keyboard without a press the request can see.
  it("drops a request once the keyboard has moved since it was made", async () => {
    const { Terminal } = await import("@xterm/xterm");
    const focus = vi.spyOn(Terminal.prototype, "focus");
    conn.focus("cell-held");
    const palette = document.createElement("input");
    document.body.appendChild(palette);
    palette.focus();
    holdUntilFirstAttach(9);
    conn.attach("cell-held", target(null), {}, tileHost(9));
    expect(focus).not.toHaveBeenCalled();
    palette.remove();
  });

  it("uses both holds up on a held first attach, with no request", async () => {
    const { Terminal } = await import("@xterm/xterm");
    const focus = vi.spyOn(Terminal.prototype, "focus");
    holdUntilFirstAttach(9);
    conn.holdFocusOnNextAttach("cell-held");
    conn.attach("cell-held", target(null), {}, tileHost(9));
    expect(focus).not.toHaveBeenCalled();
    conn.attach("cell-held", target(null), {}, tileHost(9));
    expect(focus).toHaveBeenCalledTimes(1);
  });

  // Collapsing a zoom re-focuses the cell that already has the keyboard a moment later; that moves
  // nothing, so a jump made in between still stands.
  it("keeps a request when the terminal that has the keyboard is focused again", async () => {
    const { Terminal } = await import("@xterm/xterm");
    conn.attach("cell-plain", target(null), {}, document.createElement("div"));
    const focus = vi.spyOn(Terminal.prototype, "focus");
    conn.focus("cell-held");
    await afterThisTask();
    conn.focus("cell-plain");
    holdUntilFirstAttach(9);
    conn.attach("cell-held", target(null), {}, tileHost(9));
    expect(focus).toHaveBeenCalledTimes(2);
  });

  it("keeps an uncontested request past the task that made it", async () => {
    const { Terminal } = await import("@xterm/xterm");
    const focus = vi.spyOn(Terminal.prototype, "focus");
    conn.focus("cell-held");
    await afterThisTask();
    holdUntilFirstAttach(9);
    conn.attach("cell-held", target(null), {}, tileHost(9));
    expect(focus).toHaveBeenCalledTimes(1);
  });

  // A grid shortcut claims its key at window capture and stops it; it is still a newer choice.
  it("forgets a request on a later key a grid shortcut claims", async () => {
    const { Terminal } = await import("@xterm/xterm");
    const focus = vi.spyOn(Terminal.prototype, "focus");
    const claim = (e: Event): void => e.stopPropagation();
    window.addEventListener("keydown", claim, { capture: true });
    conn.focus("cell-held");
    await afterThisTask();
    document.body.dispatchEvent(new Event("keydown", { bubbles: true }));
    window.removeEventListener("keydown", claim, { capture: true });
    holdUntilFirstAttach(9);
    conn.attach("cell-held", target(null), {}, tileHost(9));
    expect(focus).not.toHaveBeenCalled();
  });

  // Clicking into another terminal, or typing on, is a newer choice than the jump.
  it.each(["pointerdown", "keydown"])("forgets an early focus request on the user's next %s", async (type) => {
    const { Terminal } = await import("@xterm/xterm");
    const focus = vi.spyOn(Terminal.prototype, "focus");
    conn.focus("cell-held");
    await afterThisTask();
    document.body.dispatchEvent(new Event(type, { bubbles: true }));
    holdUntilFirstAttach(9);
    conn.attach("cell-held", target(null), {}, tileHost(9));
    expect(focus).not.toHaveBeenCalled();
  });

  // The jump's own key press is still being dispatched when the request is made.
  it("keeps the request through a press in the same task that made it", async () => {
    const { Terminal } = await import("@xterm/xterm");
    const focus = vi.spyOn(Terminal.prototype, "focus");
    conn.focus("cell-held");
    document.body.dispatchEvent(new Event("keydown", { bubbles: true }));
    holdUntilFirstAttach(9);
    conn.attach("cell-held", target(null), {}, tileHost(9));
    expect(focus).toHaveBeenCalledTimes(1);
  });
});
