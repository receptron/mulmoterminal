// A save over what another tab stored since this tab met storage (#4091): what is written, and what
// is sent to the server. The browser's storage is shared by the tabs; another tab is played here by
// writing to it directly, and by the storage event it would raise.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { A, B, DEBOUNCE_MS, loadMirror as load, refuseLayoutsHolding, sessionsSent, stored, storedSessions } from "./gridLayoutMirrorHarness";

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

  // The server closed A, and another tab opened it again in a cell of its own before this one let go of its cell (#4216).
  it.each([
    { name: "keeps the cell another tab opened, as it stored it", isTheirs: true, expected: [B, A] },
    { name: "takes this tab's own cell out", isTheirs: false, expected: [B] },
  ])("$name when it lets go for a close", async ({ isTheirs, expected }) => {
    const [own, theirs] = ["00000000-0000-4000-8000-000000000001", "00000000-0000-4000-8000-000000000003"];
    const other = { id: "00000000-0000-4000-8000-000000000002", session: B, cwd: "/b" };
    localStorage.setItem("grid_v2", stored([{ id: own, session: A, cwd: "/a", parked: true }, other]));
    const mirror = await load();
    const state = mirror.loadGridState();
    localStorage.setItem("grid_v2", stored([other, { id: isTheirs ? theirs : own, session: A, cwd: "/a" }]));
    state.cells.filter((cell) => cell.session === A).forEach(mirror.leaveToOtherTab);
    mirror.saveGridState({ ...state, cells: state.cells.filter((cell) => cell.session !== A) });
    expect(storedSessions()).toEqual(expected);
    expect(localStorage.getItem("grid_v2")?.includes(theirs)).toBe(isTheirs);
    expect(localStorage.getItem("grid_v2")).not.toContain('"parked":true');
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
