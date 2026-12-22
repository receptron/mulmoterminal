// A save over what another tab stored since this tab met storage (#4091): what is written, and what
// is sent to the server. The browser's storage is shared by the tabs; another tab is played here by
// writing to it directly, and by the storage event it would raise.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { A, B, DEBOUNCE_MS, loadMirror as load, refuseLayoutsHolding, sessionsSent, stored, storedSessions } from "./gridLayoutMirrorHarness";
import type { Cell, GridState } from "../../../src/components/gridTabs";

vi.mock("../../../src/composables/useNewTerminal", () => ({ restoreCell: () => undefined }));

let posted: unknown[] = [];
const posts = () => posted.map((body) => ({ body }));

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
  posted = [];
  globalThis.fetch = vi.fn(async (_url: unknown, init?: RequestInit) => {
    if (init?.method === "POST") posted.push(JSON.parse(String(init.body)));
    return new Response(JSON.stringify({ layout: null, attached: [] }), { status: 200 });
  });
});
afterEach(() => vi.useRealTimers());

describe("a save over what another tab stored", () => {
  const C = "33333333-3333-4333-8333-333333333333";

  it("keeps the cell another tab opened, and copies it to the server", async () => {
    localStorage.setItem("grid_v2", stored([{ session: A, cwd: "/a" }]));
    const mirror = await load();
    const state = mirror.loadGridState();
    localStorage.setItem(
      "grid_v2",
      stored([
        { session: A, cwd: "/a" },
        { session: B, cwd: "/b" },
      ]),
    ); // the other tab
    const mine = {
      ...state,
      cells: [...state.cells, { uid: state.nextUid, id: "44444444-4444-4444-8444-444444444444", session: C, cwd: "/c" }],
      nextUid: state.nextUid + 1,
    };
    mirror.saveGridState(mine);

    expect(storedSessions()).toEqual([A, B, C]);
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS);
    expect(posts().at(-1)?.body).toMatchObject({ layout: { cells: [{ session: A }, { session: B }, { session: C }] } });
  });

  it("leaves out the cell another tab closed", async () => {
    localStorage.setItem(
      "grid_v2",
      stored([
        { session: A, cwd: "/a" },
        { session: B, cwd: "/b" },
      ]),
    );
    const mirror = await load();
    const state = mirror.loadGridState();
    localStorage.setItem("grid_v2", stored([{ session: B, cwd: "/b" }])); // the other tab closed A
    mirror.saveGridState({ ...state, page: 0 });
    expect(storedSessions()).toEqual([B]);
  });

  it("leaves out the cell this tab closed", async () => {
    localStorage.setItem(
      "grid_v2",
      stored([
        { session: A, cwd: "/a" },
        { session: B, cwd: "/b" },
      ]),
    );
    const mirror = await load();
    const state = mirror.loadGridState();
    mirror.saveGridState({ ...state, cells: state.cells.filter((cell) => cell.session !== A) });
    expect(storedSessions()).toEqual([B]);
  });

  // Never stored, so its absence next time is not another tab closing it.
  it("keeps a session this tab closed once another tab opens it again", async () => {
    localStorage.setItem(
      "grid_v2",
      stored([
        { session: A, cwd: "/a" },
        { session: B, cwd: "/b" },
      ]),
    );
    const mirror = await load();
    const state = mirror.loadGridState();
    const withoutA = { ...state, cells: state.cells.filter((cell) => cell.session !== A) };
    mirror.saveGridState(withoutA);
    localStorage.setItem(
      "grid_v2",
      stored([
        { session: B, cwd: "/b" },
        { session: A, cwd: "/a" },
      ]),
    ); // the other tab reopened A
    mirror.saveGridState({ ...withoutA, page: 0 });
    expect(storedSessions()).toEqual([B, A]);
  });

  // The server closed A here, or answered for it: only that one cell of what is stored may change (#4216).
  describe("a change of one cell", () => {
    const [own, theirs, other] = [1, 2, 3].map((n) => `00000000-0000-4000-8000-00000000000${n}`);
    const mine = [
      { id: own, session: A, cwd: "/a" },
      { id: other, session: B, cwd: "/b" },
    ];
    const without = (state: GridState, cell: Cell): GridState => ({ ...state, cells: state.cells.filter((each) => each !== cell) });
    const loaded = async () => {
      localStorage.setItem("grid_v2", stored(mine));
      const mirror = await load();
      const state = mirror.loadGridState();
      const [cell] = state.cells;
      if (!cell) throw new Error("no cell");
      return { mirror, state, cell };
    };

    it("takes this tab's cell out, and sends what is stored then", async () => {
      const { mirror, state, cell } = await loaded();
      expect(mirror.saveCellChange(cell, null, without(state, cell))).toBe(true);
      expect(storedSessions()).toEqual([B]);
      await vi.advanceTimersByTimeAsync(DEBOUNCE_MS);
      expect(sessionsSent(posts().at(-1)?.body)).toEqual([B]);
    });

    it("sends what the change left when the browser's copy is gone by then", async () => {
      const { mirror, state, cell } = await loaded();
      mirror.saveGridState(state);
      expect(mirror.saveCellChange(cell, null, without(state, cell))).toBe(true);
      localStorage.removeItem("grid_v2");
      await vi.advanceTimersByTimeAsync(DEBOUNCE_MS);
      expect(sessionsSent(posts().at(-1)?.body)).toEqual([B]);
    });

    it("leaves the cell another tab opened, then and at the next save", async () => {
      const { mirror, state, cell } = await loaded();
      localStorage.setItem(
        "grid_v2",
        stored([
          { id: theirs, session: A, cwd: "/a", parked: true, openedAt: 5 },
          { ...mine[1], session: B, cwd: "/b" },
        ]),
      );
      expect(mirror.saveCellChange(cell, null, without(state, cell))).toBe(true);
      mirror.saveGridState(without(state, cell));
      expect(storedSessions()).toEqual([B, A]);
      expect(localStorage.getItem("grid_v2")).toContain(theirs);
      expect(localStorage.getItem("grid_v2")).toContain('"parked":true');
    });

    it("sends the cell another tab opened when the browser's copy is gone by then", async () => {
      const { mirror, state, cell } = await loaded();
      const reopened = { id: theirs, session: A, cwd: "/a", parked: true, openedAt: 5 };
      localStorage.setItem("grid_v2", stored([reopened, { id: other, session: B, cwd: "/b" }]));
      mirror.saveGridState(state);
      expect(mirror.saveCellChange(cell, null, without(state, cell))).toBe(true);
      localStorage.removeItem("grid_v2");
      await vi.advanceTimersByTimeAsync(DEBOUNCE_MS);
      expect(posts().at(-1)?.body).toMatchObject({ layout: { cells: [reopened, { session: B }] } });
    });

    it("leaves the saving to the whole grid when nothing is stored or the browser refuses", async () => {
      const { mirror, state, cell } = await loaded();
      localStorage.removeItem("grid_v2");
      expect(mirror.saveCellChange(cell, null, without(state, cell))).toBe(false);
      localStorage.setItem("grid_v2", stored(mine));
      const refusal = refuseLayoutsHolding(B);
      expect(mirror.saveCellChange(cell, null, without(state, cell))).toBe(false);
      refusal.mockRestore();
      expect(storedSessions()).toEqual([A, B]);
    });

    it("keeps the first session of a cell whose page was left while it was being set up", async () => {
      const { mirror, state } = await loaded();
      const waiting: Cell = { uid: 7, id: theirs ?? "", session: null, cwd: "/c", agent: "codex" };
      mirror.saveGridState({ ...state, cells: [...state.cells, waiting], nextUid: 8 });
      const answered = { ...waiting, session: C };
      const after = { ...state, cells: [...state.cells, answered], nextUid: 8 };
      expect(mirror.saveCellChange(waiting, answered, after)).toBe(true);
      expect((await load()).loadGridState().cells.at(-1)).toMatchObject({ id: theirs, session: C, agent: "codex" });
    });

    it("keeps the zoom on the neighbour of an enlarged cell that went", async () => {
      const { mirror, state, cell } = await loaded();
      const zoomed = { ...state, expanded: cell.uid };
      mirror.saveGridState(zoomed);
      const neighbour = state.cells[1]?.uid ?? null;
      expect(mirror.saveCellChange(cell, null, { ...without(zoomed, cell), expanded: neighbour })).toBe(true);
      const reloaded = (await load()).loadGridState();
      expect(reloaded.cells.find(({ uid }) => uid === reloaded.expanded)?.session).toBe(B);
    });

    it("leaves it to the whole grid while a save of that is still owed", async () => {
      const { mirror, state, cell } = await loaded();
      const refusal = refuseLayoutsHolding(B);
      mirror.saveGridState({ ...state });
      refusal.mockRestore();
      expect(mirror.saveCellChange(cell, null, without(state, cell))).toBe(false);
    });
  });

  // The send comes a second after the save, and the copy held then can be older than the browser's.
  it("sends the server what the browser holds when it sends, not what this tab saved", async () => {
    localStorage.setItem("grid_v2", stored([{ session: A, cwd: "/a" }]));
    const mirror = await load();
    const state = mirror.loadGridState();
    mirror.saveGridState({ ...state, page: 0 });
    localStorage.setItem(
      "grid_v2",
      stored([
        { session: A, cwd: "/a" },
        { session: B, cwd: "/b" },
      ]),
    ); // the other tab, before the send
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS);
    expect(posts().at(-1)?.body).toMatchObject({ layout: { cells: [{ session: A }, { session: B }] } });
  });

  // While the browser refuses, the server's copy is the only place this tab's grid can go.
  it("sends this tab's grid, over what the browser holds, while the browser still refuses it", async () => {
    localStorage.setItem("grid_v2", stored([{ session: A, cwd: "/a" }]));
    const mirror = await load();
    const state = mirror.loadGridState();
    const withB = {
      ...state,
      cells: [...state.cells, { uid: state.nextUid, id: "44444444-4444-4444-8444-444444444444", session: B, cwd: "/b" }],
      nextUid: state.nextUid + 1,
    };
    const refuse = refuseLayoutsHolding(B);
    mirror.saveGridState(withB);
    localStorage.setItem("grid_v2", stored([])); // the other tab closed A
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS);
    refuse.mockRestore();
    expect(sessionsSent(posts().at(-1)?.body)).toEqual([B]);
    expect(storedSessions()).toEqual([]);
  });

  it("sends nothing this tab closed while the browser refused the save that closed it", async () => {
    localStorage.setItem("grid_v2", stored([{ session: A, cwd: "/a" }]));
    const mirror = await load();
    const state = mirror.loadGridState();
    const refuse = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("QuotaExceededError");
    });
    mirror.saveGridState({ ...state, cells: [] });
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS);
    refuse.mockRestore();
    expect(sessionsSent(posts().at(-1)?.body)).toEqual([]);
  });

  // Another tab's own send would otherwise put the browser's copy, without this tab's cell, over it.
  it("stores a refused grid again before sending, once the browser has room", async () => {
    localStorage.setItem("grid_v2", stored([{ session: A, cwd: "/a" }]));
    const mirror = await load();
    const state = mirror.loadGridState();
    const withB = {
      ...state,
      cells: [...state.cells, { uid: state.nextUid, id: "44444444-4444-4444-8444-444444444444", session: B, cwd: "/b" }],
      nextUid: state.nextUid + 1,
    };
    const refuse = vi.spyOn(Storage.prototype, "setItem").mockImplementationOnce(() => {
      throw new Error("QuotaExceededError");
    });
    mirror.saveGridState(withB);
    refuse.mockRestore();
    localStorage.setItem("grid_v2", stored([])); // the other tab closed A, freeing room
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS);
    expect(storedSessions()).toEqual([B]);
  });

  // Both tabs adopted one unplaced session; while this tab's save was refused, the other stored it and closed it.
  it("does not bring back on the retry a session another tab stored and closed meanwhile", async () => {
    localStorage.setItem("grid_v2", stored([{ session: A, cwd: "/a" }]));
    const mirror = await load();
    const state = mirror.loadGridState();
    const withB = {
      ...state,
      cells: [...state.cells, { uid: state.nextUid, id: "44444444-4444-4444-8444-444444444444", session: B, cwd: "/b" }],
      nextUid: state.nextUid + 1,
    };
    const refuse = vi.spyOn(Storage.prototype, "setItem").mockImplementationOnce(() => {
      throw new Error("QuotaExceededError");
    });
    mirror.saveGridState(withB);
    refuse.mockRestore();
    const otherTabStores = (value: string) => {
      localStorage.setItem("grid_v2", value);
      window.dispatchEvent(new StorageEvent("storage", { key: "grid_v2", newValue: value, storageArea: localStorage }));
    };
    otherTabStores(
      stored([
        { session: A, cwd: "/a" },
        { session: B, cwd: "/b" },
      ]),
    );
    otherTabStores(stored([{ session: A, cwd: "/a" }]));
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS);
    expect(storedSessions()).toEqual([A]);
    expect(sessionsSent(posts().at(-1)?.body)).toEqual([A]);
  });

  it("counts only the grid's own key in another tab's storage events", async () => {
    localStorage.setItem("grid_v2", stored([{ session: A, cwd: "/a" }]));
    const mirror = await load();
    const state = mirror.loadGridState();
    const withB = {
      ...state,
      cells: [...state.cells, { uid: state.nextUid, id: "44444444-4444-4444-8444-444444444444", session: B, cwd: "/b" }],
      nextUid: state.nextUid + 1,
    };
    const refuse = vi.spyOn(Storage.prototype, "setItem").mockImplementationOnce(() => {
      throw new Error("QuotaExceededError");
    });
    mirror.saveGridState(withB);
    refuse.mockRestore();
    const elsewhere = stored([
      { session: A, cwd: "/a" },
      { session: B, cwd: "/b" },
    ]);
    window.dispatchEvent(new StorageEvent("storage", { key: "grid_state_v1", newValue: elsewhere, storageArea: localStorage }));
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS);
    expect(storedSessions()).toEqual([A, B]);
  });

  it("keeps this tab's new cell after the browser refused the write that held it", async () => {
    localStorage.setItem("grid_v2", stored([{ session: A, cwd: "/a" }]));
    const mirror = await load();
    const state = mirror.loadGridState();
    const mine = {
      ...state,
      cells: [...state.cells, { uid: state.nextUid, id: "44444444-4444-4444-8444-444444444444", session: C, cwd: "/c" }],
      nextUid: state.nextUid + 1,
    };
    const refuse = vi.spyOn(Storage.prototype, "setItem").mockImplementationOnce(() => {
      throw new Error("QuotaExceededError");
    });
    expect(mirror.saveGridState(mine)).toBe(false);
    refuse.mockRestore();
    mirror.saveGridState(mine);
    expect(storedSessions()).toEqual([A, C]);
  });
});
