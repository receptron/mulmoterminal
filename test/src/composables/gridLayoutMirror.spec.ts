// The grid's layout copied to the server, and offered back to a grid that loaded without one (#3427).
// The module keeps its state at module level, so each test loads a fresh copy after its mocks.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { nextTick } from "vue";

import { A, B, DEBOUNCE_MS, loadMirror as load, sessionsSent, stored } from "./gridLayoutMirrorHarness";

const opened = vi.hoisted(() => ({ cells: [] as unknown[] }));
vi.mock("../../../src/composables/useNewTerminal", () => ({ restoreCell: (cell: unknown) => opened.cells.push(cell) }));

interface Call {
  method: string;
  body: unknown;
}
let calls: Call[] = [];
let serverCopy: unknown = null;
let attached: string[] = [];
let postStatus = 200;

const settle = async () => {
  for (let i = 0; i < 5; i++) await Promise.resolve();
  await nextTick();
};
const posts = () => calls.filter((c) => c.method === "POST");

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
  opened.cells.length = 0;
  calls = [];
  serverCopy = null;
  attached = [];
  postStatus = 200;
  globalThis.fetch = vi.fn(async (_url: unknown, init?: RequestInit) => {
    const method = init?.method ?? "GET";
    calls.push({ method, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    const status = method === "POST" ? postStatus : 200;
    return { ok: status < 400, status, json: async () => ({ layout: serverCopy, attached }) } as Response;
  }) as unknown as typeof fetch;
});
afterEach(() => vi.useRealTimers());

describe("a grid that loads with its sessions", () => {
  it("does not ask the server, and copies each change to it after a pause", async () => {
    localStorage.setItem("grid_v2", stored([{ session: A, cwd: "/a" }]));
    const mirror = await load();
    const state = mirror.loadGridState();
    expect(calls).toEqual([]);
    mirror.saveGridState(state);
    mirror.saveGridState(state);
    expect(posts()).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS);
    expect(posts()).toHaveLength(1);
    expect(posts()[0]?.body).toMatchObject({ layout: { cells: [{ session: A }] } });
  });

  // A full disk refuses the browser's write; the server's copy is exactly what that case needs.
  it("still copies to the server when the browser cannot store it", async () => {
    localStorage.setItem("grid_v2", stored([{ session: A, cwd: "/a" }]));
    const mirror = await load();
    const state = mirror.loadGridState();
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("full", "QuotaExceededError");
    });
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    mirror.saveGridState(state);
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS);
    expect(posts()).toHaveLength(1);
    vi.restoreAllMocks();
  });
});

describe("a copy that did not reach the server", () => {
  const beacons: unknown[] = [];
  beforeEach(() => {
    beacons.length = 0;
    Object.defineProperty(navigator, "sendBeacon", { configurable: true, value: (_url: string, data: Blob) => beacons.push(data) > 0 });
  });

  // The server's copy would otherwise stay on the previous layout until the next change.
  it("stays pending after a refused POST, so leaving the page sends it", async () => {
    localStorage.setItem("grid_v2", stored([{ session: A, cwd: "/a" }]));
    postStatus = 500;
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const mirror = await load();
    mirror.saveGridState(mirror.loadGridState());
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS);
    expect(posts()).toHaveLength(1);
    window.dispatchEvent(new Event("pagehide"));
    expect(beacons).toHaveLength(1);
    vi.restoreAllMocks();
  });
});

describe("the legacy key", () => {
  const LEGACY = JSON.stringify({ sessions: [A], cwds: ["/a"], expanded: null });

  it("is dropped once the new key holds its sessions", async () => {
    localStorage.setItem("grid_state_v1", LEGACY);
    const mirror = await load();
    mirror.loadGridState();
    expect(localStorage.getItem("grid_state_v1")).toBeNull();
    expect(localStorage.getItem("grid_v2")).toContain(A);
  });

  // A reload before the server copy lands would otherwise find neither key holding the sessions.
  it("is kept when the browser could not store the new one", async () => {
    localStorage.setItem("grid_state_v1", LEGACY);
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("full", "QuotaExceededError");
    });
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const mirror = await load();
    mirror.loadGridState();
    vi.restoreAllMocks();
    expect(localStorage.getItem("grid_state_v1")).toBe(LEGACY);
  });

  // Migrated to an empty grid, it is the load the offer is for: its own save must not reach the
  // server before the user answers, or it replaces the copy being offered (#4110).
  describe.each([
    ["no sessions", JSON.stringify({ sessions: [] })],
    ["no valid session ids", JSON.stringify({ sessions: ["not-a-session"], cwds: ["/a"] })],
  ])("holding %s", (_label, legacy) => {
    beforeEach(() => {
      localStorage.setItem("grid_state_v1", legacy);
      serverCopy = JSON.parse(stored([{ session: A, cwd: "/a" }]));
    });

    it("sends nothing while the offer is open", async () => {
      const mirror = await load();
      mirror.loadGridState();
      await settle();
      expect(mirror.offeredCells.value?.map((c) => c.session)).toEqual([A]);
      await vi.advanceTimersByTimeAsync(DEBOUNCE_MS * 5);
      expect(posts()).toHaveLength(0);
    });

    it("sends the migrated grid once the offer is dismissed", async () => {
      const mirror = await load();
      mirror.loadGridState();
      await settle();
      await vi.advanceTimersByTimeAsync(DEBOUNCE_MS * 5);
      mirror.dismissOfferedCells();
      await vi.advanceTimersByTimeAsync(DEBOUNCE_MS);
      expect(posts()).toHaveLength(1);
    });
  });
});

describe("a grid that loads with none", () => {
  it("offers the cells of the server's copy that are not shown anywhere", async () => {
    serverCopy = JSON.parse(
      stored([
        { session: A, cwd: "/a" },
        { session: B, cwd: "/b" },
      ]),
    );
    attached = [B];
    const mirror = await load();
    mirror.loadGridState();
    await settle();
    expect(mirror.offeredCells.value?.map((c) => c.session)).toEqual([A]);
  });

  // Its first change would otherwise overwrite the copy it is offering.
  it("holds its writes while the offer is open", async () => {
    serverCopy = JSON.parse(stored([{ session: A, cwd: "/a" }]));
    const mirror = await load();
    const state = mirror.loadGridState();
    await settle();
    mirror.saveGridState(state);
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS * 5);
    expect(posts()).toHaveLength(0);
  });

  it("opens the offered cells on Restore, then copies the grid again", async () => {
    serverCopy = JSON.parse(
      stored([
        { session: A, cwd: "/a" },
        { session: B, cwd: "/b" },
      ]),
    );
    const mirror = await load();
    const state = mirror.loadGridState();
    await settle();
    await mirror.restoreOfferedCells();
    expect(opened.cells).toEqual([expect.objectContaining({ session: A, cwd: "/a" }), expect.objectContaining({ session: B, cwd: "/b" })]);
    expect(mirror.offeredCells.value).toBeNull();
    mirror.saveGridState(state);
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS);
    expect(posts()).toHaveLength(1);
  });

  // The bar can sit on screen while another tab opens one of its sessions.
  it("leaves out on Restore a session another tab opened since the offer", async () => {
    serverCopy = JSON.parse(
      stored([
        { session: A, cwd: "/a" },
        { session: B, cwd: "/b" },
      ]),
    );
    const mirror = await load();
    mirror.loadGridState();
    await settle();
    attached = [B];
    await mirror.restoreOfferedCells();
    expect(opened.cells).toEqual([expect.objectContaining({ session: A })]);
  });

  // A remote cell with the same session id is another conversation (#4157). The server reports this
  // machine's attached sessions, so a local one attached elsewhere leaves the remote cell offered.
  it("restores a remote cell whose session id a local one attached elsewhere shares", async () => {
    serverCopy = {
      cells: [
        { uid: 0, session: A, cwd: "/a", remoteHost: "box" },
        { uid: 1, session: A, cwd: "/a" },
      ],
      expanded: null,
      page: 0,
      nextUid: 2,
      sortMode: "manual",
    };
    const mirror = await load();
    mirror.loadGridState();
    await settle();
    attached = [A];
    await mirror.restoreOfferedCells();
    expect(opened.cells).toEqual([expect.objectContaining({ session: A, remoteHost: "box" })]);
  });

  // ...or closes one: restoring it would bring back what was closed.
  it("leaves out on Restore a session the server's copy no longer holds", async () => {
    serverCopy = JSON.parse(
      stored([
        { session: A, cwd: "/a" },
        { session: B, cwd: "/b" },
      ]),
    );
    const mirror = await load();
    mirror.loadGridState();
    await settle();
    serverCopy = JSON.parse(stored([{ session: A, cwd: "/a" }]));
    await mirror.restoreOfferedCells();
    expect(opened.cells).toEqual([expect.objectContaining({ session: A })]);
  });

  // Opened again in another tab since the offer, moved and set aside there, and no longer shown by any.
  it("opens on Restore the cell as the copy has it then", async () => {
    serverCopy = JSON.parse(stored([{ session: A, cwd: "/a", openedAt: 1 }]));
    const mirror = await load();
    mirror.loadGridState();
    await settle();
    serverCopy = JSON.parse(stored([{ session: A, cwd: "/moved", parked: true, openedAt: 2 }]));
    await mirror.restoreOfferedCells();
    expect(opened.cells).toEqual([expect.objectContaining({ session: A, cwd: "/moved", parked: true })]);
  });

  it.each([true, false])("opens once on Restore, and as opened last, a session the copy has two cells for (that one first: %s)", async (lastFirst) => {
    const twice = [
      { session: A, cwd: "/last", openedAt: 5 },
      { session: A, cwd: "/first", openedAt: 1 },
    ];
    serverCopy = JSON.parse(stored(lastFirst ? twice : twice.reverse()));
    const mirror = await load();
    mirror.loadGridState();
    await settle();
    await mirror.restoreOfferedCells();
    expect(opened.cells).toEqual([expect.objectContaining({ session: A, cwd: "/last" })]);
  });

  // A session this grid only carried into its write, which no tab is showing, is still offered.
  it("opens on Restore a session this tab only carried into its write", async () => {
    serverCopy = JSON.parse(stored([{ session: A, cwd: "/a" }]));
    const mirror = await load();
    const state = mirror.loadGridState();
    await settle();
    localStorage.setItem("grid_v2", stored([{ session: A, cwd: "/a" }])); // another tab's write, then that tab went
    mirror.saveGridState(state);
    await mirror.restoreOfferedCells();
    expect(opened.cells).toEqual([expect.objectContaining({ session: A })]);
  });

  // The server answers a copy it could not read as no layout, which is not a copy now empty.
  it.each([
    ["no layout", null],
    ["a layout it cannot read", { cells: "not cells" }],
  ])("keeps the offer, opening nothing, when the copy comes back as %s", async (_name, copy) => {
    serverCopy = JSON.parse(stored([{ session: A, cwd: "/a" }]));
    const mirror = await load();
    const state = mirror.loadGridState();
    await settle();
    mirror.saveGridState(state);
    serverCopy = copy;
    await mirror.restoreOfferedCells();
    expect(opened.cells).toEqual([]);
    expect(mirror.offeredCells.value?.map((c) => c.session)).toEqual([A]);
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS);
    expect(posts()).toHaveLength(0);
  });

  it("restores nothing, and lets go of the offer, when the copy is now empty", async () => {
    serverCopy = JSON.parse(stored([{ session: A, cwd: "/a" }]));
    const mirror = await load();
    mirror.loadGridState();
    await settle();
    serverCopy = JSON.parse(stored([]));
    await mirror.restoreOfferedCells();
    expect(opened.cells).toEqual([]);
    expect(mirror.offeredCells.value).toBeNull();
  });

  it("keeps the offer, opening nothing, when it cannot ask again", async () => {
    serverCopy = JSON.parse(stored([{ session: A, cwd: "/a" }]));
    const mirror = await load();
    mirror.loadGridState();
    await settle();
    globalThis.fetch = vi.fn(async () => {
      throw new TypeError("offline");
    }) as unknown as typeof fetch;
    await mirror.restoreOfferedCells();
    expect(opened.cells).toEqual([]);
    expect(mirror.offeredCells.value?.map((c) => c.session)).toEqual([A]);
  });

  it("opens each cell once however often Restore is pressed", async () => {
    serverCopy = JSON.parse(stored([{ session: A, cwd: "/a" }]));
    const mirror = await load();
    mirror.loadGridState();
    await settle();
    await Promise.all([mirror.restoreOfferedCells(), mirror.restoreOfferedCells()]);
    expect(opened.cells).toHaveLength(1);
  });

  it("opens nothing on Dismiss, and sends the change it held back", async () => {
    serverCopy = JSON.parse(stored([{ session: A, cwd: "/a" }]));
    const mirror = await load();
    const state = mirror.loadGridState();
    await settle();
    mirror.saveGridState(state);
    mirror.dismissOfferedCells();
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS);
    expect(opened.cells).toEqual([]);
    expect(mirror.offeredCells.value).toBeNull();
    expect(posts()).toHaveLength(1);
  });

  it("offers nothing and stops holding when the server has no copy", async () => {
    const mirror = await load();
    const state = mirror.loadGridState();
    await settle();
    expect(mirror.offeredCells.value).toBeNull();
    mirror.saveGridState(state);
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS);
    expect(posts()).toHaveLength(1);
  });

  it("offers nothing and stops holding when the server cannot be asked", async () => {
    globalThis.fetch = vi.fn(async () => {
      throw new TypeError("offline");
    }) as unknown as typeof fetch;
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const mirror = await load();
    mirror.loadGridState();
    await settle();
    expect(mirror.offeredCells.value).toBeNull();
    vi.restoreAllMocks();
  });
});

// The last second before the page goes would otherwise never leave it — but a held grid's change
// must not leave it either, or closing the tab overwrites the copy being offered.
describe("leaving the page", () => {
  const beacons: unknown[] = [];
  beforeEach(() => {
    beacons.length = 0;
    Object.defineProperty(navigator, "sendBeacon", {
      configurable: true,
      value: (_url: string, data: Blob) => beacons.push(data) > 0,
    });
  });

  it("sends a change that has not gone yet", async () => {
    localStorage.setItem("grid_v2", stored([{ session: A, cwd: "/a" }]));
    const mirror = await load();
    mirror.saveGridState(mirror.loadGridState());
    window.dispatchEvent(new Event("pagehide"));
    expect(beacons).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS);
    expect(posts()).toHaveLength(0);
  });

  it("sends what the browser holds when the page goes, not what this tab saved", async () => {
    localStorage.setItem("grid_v2", stored([{ session: A, cwd: "/a" }]));
    const mirror = await load();
    mirror.saveGridState(mirror.loadGridState());
    localStorage.setItem(
      "grid_v2",
      stored([
        { session: A, cwd: "/a" },
        { session: B, cwd: "/b", openedAt: 5 },
      ]),
    ); // the other tab
    window.dispatchEvent(new Event("pagehide"));
    const beacon = beacons[0];
    if (!(beacon instanceof Blob)) throw new Error("no beacon was sent");
    const sent = JSON.parse(await beacon.text());
    expect(sessionsSent(sent)).toEqual([A, B]);
    expect(sent.layout.cells[1].openedAt).toBe(5);
  });

  it("sends nothing while the offer is open", async () => {
    serverCopy = JSON.parse(stored([{ session: A, cwd: "/a" }]));
    const mirror = await load();
    const state = mirror.loadGridState();
    await settle();
    mirror.saveGridState(state);
    window.dispatchEvent(new Event("pagehide"));
    expect(beacons).toHaveLength(0);
  });
});

// The grid and the office show one set of cells. What is stored is the cells with the GRID's view;
// the conversation the office has enlarged is kept beside it.
describe("the office's view of the grid", () => {
  const enter = async () => {
    window.history.replaceState(null, "", "/office");
    return await load();
  };
  afterEach(() => window.history.replaceState(null, "", "/"));

  const withView = (expanded: number | null, page: number) =>
    JSON.stringify({
      ...JSON.parse(
        stored([
          { session: A, cwd: "/a" },
          { session: B, cwd: "/w" },
        ]),
      ),
      expanded,
      page,
    });

  it("loads the same cells as the grid, with the conversation it showed last enlarged", async () => {
    localStorage.setItem("grid_v2", withView(0, 0));
    localStorage.setItem("office_shown_v1", B);
    const mirror = await enter();
    const state = mirror.loadGridState();
    expect(state.cells.map((cell) => cell.session)).toEqual([A, B]);
    expect(state.expanded).toBe(1);
  });

  // A remote terminal carrying the same session id is another conversation (#4152), wherever it sits.
  const remoteFirst = (shown: number | null) =>
    JSON.stringify({
      cells: [
        { uid: 0, session: B, cwd: "/w", remoteHost: "box" },
        { uid: 1, session: A, cwd: "/a" },
        { uid: 2, session: B, cwd: "/w" },
      ],
      expanded: shown,
      page: 0,
      nextUid: 3,
      sortMode: "manual",
    });

  it("comes back to the local conversation it showed, not a remote cell with the same id", async () => {
    localStorage.setItem("grid_v2", remoteFirst(null));
    localStorage.setItem("office_shown_v1", B);
    const mirror = await enter();
    expect(mirror.loadGridState().expanded).toBe(2);
  });

  it("keeps a remote cell it showed apart from the local one across a reload", async () => {
    localStorage.setItem("grid_v2", remoteFirst(null));
    const first = await enter();
    const state = first.loadGridState();
    first.saveGridState({ ...state, expanded: 0 });
    expect(localStorage.getItem("office_shown_v1")).toBe(`box/${B}`);
    first.saveGridState({ ...state, expanded: 2 });
    expect(localStorage.getItem("office_shown_v1")).toBe(B);
    first.saveGridState({ ...state, expanded: 0 });
    const second = await enter();
    expect(second.loadGridState().expanded).toBe(0);
  });

  it("enlarges nothing when the conversation it showed last is gone", async () => {
    localStorage.setItem("grid_v2", withView(0, 0));
    localStorage.setItem("office_shown_v1", "33333333-3333-4333-8333-333333333333");
    const mirror = await enter();
    expect(mirror.loadGridState().expanded).toBeNull();
  });

  it("stores and sends the cells with the grid's own view, and keeps its own beside it", async () => {
    localStorage.setItem("grid_v2", withView(0, 0));
    const mirror = await enter();
    const state = mirror.loadGridState();
    expect(mirror.saveGridState({ ...state, expanded: 1, page: 3 })).toBe(true);
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS * 2);
    const kept = JSON.parse(localStorage.getItem("grid_v2") ?? "{}");
    expect([kept.expanded, kept.page]).toEqual([0, 0]);
    expect(localStorage.getItem("office_shown_v1")).toBe(B);
    expect(posts()).toHaveLength(1);
    expect(posts()[0]).toMatchObject({ body: { layout: { expanded: 0, page: 0 } } });
  });

  // A chat nothing was said in has no session to be stored by; it is still the one to come back to.
  it("comes back to a conversation with no session yet while the page lives", async () => {
    localStorage.setItem("grid_v2", withView(0, 0));
    const mirror = await enter();
    const state = mirror.loadGridState();
    const cells = [...state.cells, { uid: 9, id: "test-cell-9", session: null, cwd: "/w", autoStart: true as const }];
    mirror.saveGridState({ ...state, cells, expanded: 9 });
    expect(localStorage.getItem("office_shown_v1")).toBeNull();
    expect(mirror.officeShownLast({ ...state, cells })).toBe(9);
  });

  // Only that cell is written then, and what the office shows next is still its own, not the terminals' (#4216).
  it("keeps the grid's view, and what the office shows next, when the server closed the conversation on screen", async () => {
    localStorage.setItem("grid_v2", withView(0, 0));
    const mirror = await enter();
    const state = mirror.loadGridState();
    const [closed, next] = state.cells;
    if (!closed || !next) throw new Error("no cells");
    mirror.saveGridState({ ...state, expanded: closed.uid });
    expect(mirror.saveCellChange(closed, null, { ...state, cells: [next], expanded: next.uid })).toBe(true);
    expect(localStorage.getItem("office_shown_v1")).toBe(B);
    expect(JSON.parse(localStorage.getItem("grid_v2") ?? "{}").expanded).toBeNull();
  });

  it.each([null, B])("leaves what another tab's office has shown since, when a cell out of sight goes: %s", async (shown) => {
    localStorage.setItem("grid_v2", withView(0, 0));
    const mirror = await enter();
    const state = mirror.loadGridState();
    const [closed, other] = state.cells;
    if (!closed || !other) throw new Error("no cells");
    if (shown) localStorage.setItem("office_shown_v1", shown);
    const waiting = { ...closed, session: null };
    expect(mirror.saveCellChange(closed, null, { ...state, cells: [other], expanded: null })).toBe(true);
    expect(mirror.saveCellChange(waiting, closed, { ...state, expanded: other.uid })).toBe(true);
    expect(localStorage.getItem("office_shown_v1")).toBe(shown);
  });

  it("gives the grid its view back when the office is left", async () => {
    localStorage.setItem("grid_v2", withView(0, 0));
    const mirror = await enter();
    const state = mirror.loadGridState();
    const back = mirror.releaseGridView({ ...state, expanded: 1, page: 3 });
    expect([back.expanded, back.page]).toEqual([0, 0]);
  });

  // The grid watches for a new state to store: the one it stored in the office had the held view.
  it("hands back the view a picked terminal gave the grid, as a state to be stored again", async () => {
    localStorage.setItem("grid_v2", withView(0, 0));
    const mirror = await enter();
    const picked = { ...mirror.loadGridState(), expanded: 1 };
    mirror.saveGridState(picked);
    expect(JSON.parse(localStorage.getItem("grid_v2") ?? "{}").expanded).toBe(0);
    const back = mirror.releaseGridView(picked, true);
    expect(back).toEqual(picked);
    expect(back).not.toBe(picked);
  });

  it("leaves the grid as it is when the office was never entered", async () => {
    localStorage.setItem("grid_v2", withView(1, 0));
    const mirror = await load();
    const state = mirror.loadGridState();
    expect(state.expanded).toBe(1);
    expect(mirror.releaseGridView(state)).toBe(state);
  });

  // Earlier versions kept the office's cells in a grid of their own.
  it("takes in the conversations the office used to keep apart, once", async () => {
    localStorage.setItem("grid_v2", stored([{ session: A, cwd: "/a" }]));
    localStorage.setItem("grid_office_v1", JSON.stringify({ ...JSON.parse(stored([{ session: B, cwd: "/w" }])), expanded: 0 }));
    const mirror = await load();
    const state = mirror.loadGridState();
    expect(state.cells.map((cell) => cell.session)).toEqual([A, B]);
    expect(state.expanded).toBeNull();
    expect(localStorage.getItem("grid_office_v1")).toBeNull();
    expect(mirror.officeShownLast(state)).toBe(state.cells[1]?.uid);
    expect(localStorage.getItem("office_shown_v1")).toBe(B);
    expect(JSON.parse(localStorage.getItem("grid_v2") ?? "{}").cells).toHaveLength(2);
  });

  it("keeps apart the ones a full grid has no cell for, and what the office has shown since", async () => {
    const full = Array.from({ length: 81 }, (_unused, index) => ({ session: `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`, cwd: "/a" }));
    const SHOWN = "00000000-0000-4000-8000-000000000003";
    localStorage.setItem("grid_v2", stored(full));
    localStorage.setItem("grid_office_v1", JSON.stringify({ ...JSON.parse(stored([{ session: B, cwd: "/w" }])), expanded: 0 }));
    localStorage.setItem("office_shown_v1", SHOWN);
    const mirror = await load();
    expect(mirror.loadGridState().cells).toHaveLength(81);
    const left = JSON.parse(localStorage.getItem("grid_office_v1") ?? "{}");
    expect(left.cells.map((cell: { session: string }) => cell.session)).toEqual([B]);
    expect(localStorage.getItem("office_shown_v1")).toBe(SHOWN);
    // With room again, the next load takes it in.
    localStorage.setItem("grid_v2", stored(full.slice(0, 5)));
    const again = await load();
    expect(again.loadGridState().cells.map((cell) => cell.session)).toContain(B);
    expect(localStorage.getItem("grid_office_v1")).toBeNull();
  });
});
