// What placing a waiting session does about keyboard focus (#4046). A cell added with
// `reveal: false` still mounts, and attaching a terminal focuses it; its terminal is marked, before
// it can render, to leave focus where it is on its first attach.
import { afterEach, describe, it, expect, vi } from "vitest";
import { placeUnplacedRow, unplacedRows } from "../../../src/components/placeUnplacedRow";
import { cellSlotKey } from "../../../src/components/cellSlotKey";
import { MAX_TERMINALS, type Cell, type GridState } from "../../../src/components/gridTabs";
import { takeAttachFocusHold } from "../../../src/composables/useTerminalConnections";

const S = (n: number) => `${String(n % 10).repeat(8)}-bbbb-bbbb-bbbb-${String(n).padStart(12, "0")}`;
const cellsOf = (count: number): Cell[] => Array.from({ length: count }, (_, i) => ({ uid: i, id: `cell-${i}`, session: S(i), cwd: "/w" }));
const grid = (count = 1): GridState => ({ cells: cellsOf(count), expanded: 0, page: 0, nextUid: count, sortMode: "manual" });
const keyOfUid = (state: GridState, uid: number): string => cellSlotKey(state.cells.find((c) => c.uid === uid)?.id ?? "missing");

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("waits for a server that has to ask tmux first, for as long as that may take", async () => {
  vi.useFakeTimers();
  const TMUX_TIMEOUT_MS = 15_000;
  const answer = (): Response => new Response(JSON.stringify({ sessions: [{ id: S(904) }] }));
  vi.stubGlobal(
    "fetch",
    (_url: string, { signal }: { signal: AbortSignal }) =>
      new Promise<Response>((resolve, reject) => {
        signal.addEventListener("abort", () => reject(new Error("given up")));
        setTimeout(() => resolve(answer()), TMUX_TIMEOUT_MS);
      }),
  );
  const rows = unplacedRows();
  await vi.advanceTimersByTimeAsync(TMUX_TIMEOUT_MS);
  expect(await rows).toEqual([{ id: S(904) }]);
});

describe("placeUnplacedRow", () => {
  it("holds focus for the terminal of a cell placed unrevealed, once", () => {
    const state = placeUnplacedRow(grid(), -1, { id: S(900), reveal: false }, "/w");
    const key = keyOfUid(state, 1);
    expect(takeAttachFocusHold(key)).toBe(true);
    expect(takeAttachFocusHold(key)).toBe(false);
  });

  it("holds nothing for a revealed cell, which is the one the user is moved to", () => {
    const state = placeUnplacedRow(grid(), -1, { id: S(901), reveal: true }, "/w");
    expect(takeAttachFocusHold(keyOfUid(state, 1))).toBe(false);
  });

  it("holds each unrevealed cell of a mixed sweep and only those", () => {
    let state = placeUnplacedRow(grid(), -1, { id: S(902), reveal: true }, "/w");
    state = placeUnplacedRow(state, -1, { id: S(903), reveal: false }, "/w");
    expect(takeAttachFocusHold(keyOfUid(state, 1))).toBe(false);
    expect(takeAttachFocusHold(keyOfUid(state, 2))).toBe(true);
  });

  it("holds nothing when a full grid places nothing", () => {
    const full = grid(MAX_TERMINALS);
    expect(placeUnplacedRow(full, -1, { id: S(904), reveal: false }, "/w")).toBe(full);
    // The cell it would have made gets the next uid; no hold names it, because there is no such cell.
    expect(full.cells.some((c) => c.uid === full.nextUid)).toBe(false);
  });

  // A tiled page can bring the cell on screen long after the sweep (a sort fact that arrives late),
  // and nothing asked for it then either.
  it("keeps the hold until the cell's terminal attaches, however late", async () => {
    const state = placeUnplacedRow(grid(), -1, { id: S(905), reveal: false }, "/w");
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(takeAttachFocusHold(keyOfUid(state, 1))).toBe(true);
  });

  // The app places it, in every tab that asks: neither tab's cell may outrank one the user opened (#4220).
  it("does not count the session as opened by anyone", () => {
    const [placed] = placeUnplacedRow(grid(0), -1, { id: S(906), reveal: true }, "/w").cells;
    expect(placed?.session).toBe(S(906));
    expect(placed).not.toHaveProperty("openedAt");
  });

  it("takes the row's cwd, or the fallback when it has none", () => {
    expect(placeUnplacedRow(grid(), -1, { id: S(906), cwd: "/proj" }, "/fallback").cells[1].cwd).toBe("/proj");
    expect(placeUnplacedRow(grid(), -1, { id: S(907) }, "/fallback").cells[1].cwd).toBe("/fallback");
  });
});
