// @vitest-environment node
// A width change mid-turn would add one more copy of the agent's screen to the tmux history, so a
// resize frame's new width waits for the turn to end; its height goes at once (#2943). The decision
// itself is held-width.spec.ts; this is the connection applying it.
//
// Its own file because pty-connection.spec.ts is at the line limit.
import { describe, it, expect } from "vitest";
import { createConnectionHandlers, releaseHeldSize } from "../../../../server/session/pty/pty-connection.js";
import type { PtyEntry } from "../../../../server/session/types.js";

const SESSION = "11111111-2222-3333-4444-555555555555";

function setup() {
  let turn = true;
  const calls: string[] = [];
  const resizes: Array<[number, number]> = [];
  const sizeCheck = (id: string, { cols, rows }: { cols: number; rows: number }) => calls.push(`sizeCheck:${id}:${cols}x${rows}`);
  const redraw = (id: string, pid: number) => calls.push(`redraw:${id}:${pid}`);
  const { handleClientFrame } = createConnectionHandlers({
    outputBufferLimit: 64 * 1024,
    cancelReap: () => {},
    reap: () => {},
    setWaiting: () => {},
    raiseDialog: () => {},
    armReapForDetached: () => {},
    terminalModesOf: () => [],
    redrawTerminal: redraw,
    checkTerminalSize: sizeCheck,
    recheckTerminalSize: () => {},
    cancelTerminalSizeCheck: () => {},
    checkPaneMode: () => {},
    exitCopyMode: () => undefined,
    holdsWidth: () => turn,
  });
  const ws = { readyState: 1, OPEN: 1, send: () => {}, close: () => {} };
  const term = { pid: 4242, write: () => {}, resize: (cols: number, rows: number) => resizes.push([cols, rows]) };
  const entry = { term, ws, buffer: "", cwd: "/ws", active: true, agent: "claude", tmux: true } as unknown as PtyEntry;
  const resize = (cols: number, rows: number) =>
    handleClientFrame(entry, ws as never, { toString: () => JSON.stringify({ type: "resize", cols, rows }) }, SESSION);
  return {
    resizes,
    resize,
    sizeChecks: () => calls.filter((c) => c.startsWith("sizeCheck:")),
    release: () => releaseHeldSize(entry, SESSION, { redrawTerminal: redraw, checkTerminalSize: sizeCheck }),
    endTurn: () => {
      turn = false;
    },
  };
}

describe("a resize frame while the agent is in a turn", () => {
  it("holds a new width, sends only the height, and checks tmux against what was applied", () => {
    const { resizes, resize, sizeChecks, release, endTurn } = setup();
    resize(92, 30);
    resize(150, 40);
    expect(resizes).toEqual([
      [92, 30],
      [92, 40],
    ]);
    expect(sizeChecks()).toEqual([`sizeCheck:${SESSION}:92x30`, `sizeCheck:${SESSION}:92x40`]);
    endTurn();
    release();
    expect(resizes.at(-1)).toEqual([150, 40]);
    expect(sizeChecks().at(-1)).toBe(`sizeCheck:${SESSION}:150x40`);
    // A second release has nothing left to apply.
    release();
    expect(resizes).toHaveLength(3);
  });

  it("drops the held width when the cell comes back to the width the pty has", () => {
    const { resizes, resize, release } = setup();
    resize(92, 30);
    resize(150, 40);
    resize(92, 30);
    release();
    expect(resizes).toEqual([
      [92, 30],
      [92, 40],
      [92, 30],
    ]);
  });

  it("applies a width at once when the agent is not in a turn", () => {
    const { resizes, resize, endTurn } = setup();
    resize(92, 30);
    endTurn();
    resize(150, 40);
    expect(resizes).toEqual([
      [92, 30],
      [150, 40],
    ]);
  });
});
