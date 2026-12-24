// @vitest-environment node
// A viewed pane suppresses "blocked", so a dialog that opened while the terminal was on screen
// never raised the flag. Covering that terminal with the chat view hides the dialog; the view frame
// that says so raises what was suppressed. A pane that merely leaves view does not (#3610).
//
// Its own file because pty-connection.spec.ts is at the line limit.
import { afterEach, describe, it, expect } from "vitest";
import { createConnectionHandlers } from "../../../../server/session/pty/pty-connection.js";
import { ptys } from "../../../../server/session/registry.js";
import type { PtyEntry } from "../../../../server/session/types.js";

const SESSION = "11111111-2222-3333-4444-555555555555";

afterEach(() => void ptys.delete(SESSION));
const answered = () => new Promise((resolve) => setImmediate(resolve));

function setup(permissionPending: boolean) {
  const calls: string[] = [];
  const { handleClientFrame } = createConnectionHandlers({
    outputBufferLimit: 64 * 1024,
    cancelReap: () => {},
    reap: () => {},
    setWaiting: (id, waiting, event) => calls.push([`setWaiting:${id}:${waiting}`, event].filter(Boolean).join(":")),
    raiseDialog: (id) => calls.push(`raiseDialog:${id}`),
    permissionPending: async () => permissionPending,
    armReapForDetached: () => {},
    terminalModesOf: () => [],
    redrawTerminal: () => {},
    checkTerminalSize: () => {},
    recheckTerminalSize: () => {},
    cancelTerminalSizeCheck: () => {},
    checkPaneMode: () => {},
    exitCopyMode: () => {},
  });
  const ws = { readyState: 1, OPEN: 1, send: () => {}, close: () => {} };
  const entry = { ws, active: true } as unknown as PtyEntry;
  ptys.set(SESSION, entry);
  const send = (frame: Record<string, unknown>) => handleClientFrame(entry, ws as never, { toString: () => JSON.stringify(frame) }, SESSION);
  return { calls, entry, send };
}

describe("a view frame from a covered terminal", () => {
  it("raises the dialog the viewed pane had suppressed", async () => {
    const { calls, entry, send } = setup(true);
    send({ type: "view", active: false, covered: true });
    await answered();
    expect(entry.active).toBe(false);
    expect(calls).toEqual([`raiseDialog:${SESSION}`]);
  });

  it("raises nothing for a pane that only left view", async () => {
    const { calls, send } = setup(true);
    send({ type: "view", active: false });
    await answered();
    expect(calls).toEqual([]);
  });

  it("raises nothing when the session is not waiting on a dialog", async () => {
    const { calls, send } = setup(false);
    send({ type: "view", active: false, covered: true });
    await answered();
    expect(calls).toEqual([]);
  });

  it.each<[string, (entry: PtyEntry) => unknown]>([
    ["came back into view", (entry) => Object.assign(entry, { active: true })],
    ["closed", () => ptys.delete(SESSION)],
  ])("raises nothing when the pane %s while the dialog was looked up", async (_what, meanwhile) => {
    const { calls, entry, send } = setup(true);
    send({ type: "view", active: false, covered: true });
    meanwhile(entry);
    await answered();
    expect(calls).toEqual([]);
  });
});
