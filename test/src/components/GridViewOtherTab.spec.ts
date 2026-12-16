import { describe, it, expect, vi, beforeEach } from "vitest";
import { mount, flushPromises } from "@vue/test-utils";
import { router } from "../../../src/router";

// Two tabs on one grid (#4091). A tab that missed another's write used to save its stale copy over
// it on its next change — an unplaced session adopted on a pub/sub push is the one in the issue.
const pubsub = vi.hoisted(() => {
  const handlers = new Map<string, Set<(data: unknown) => void>>();
  return {
    handlers,
    push(channel: string, data: unknown) {
      handlers.get(channel)?.forEach((cb) => cb(data));
    },
  };
});
vi.mock("../../../src/composables/usePubSub", () => ({
  usePubSub: () => ({
    subscribe: (channel: string, cb: (data: unknown) => void) => {
      const set = pubsub.handlers.get(channel) ?? new Set();
      set.add(cb);
      pubsub.handlers.set(channel, set);
      return () => set.delete(cb);
    },
    onReconnect: () => () => {},
  }),
}));

const MINE = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const THEIRS = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const ADOPTED = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const CELL_ID = { mine: "11111111-1111-4111-8111-111111111111", theirs: "22222222-2222-4222-8222-222222222222" };

const layout = (cells: Array<{ id: string; session: string }>, expanded: number | null = null): string =>
  JSON.stringify({ cells: cells.map((cell, uid) => ({ uid, cwd: "/w", ...cell })), expanded, page: 0, nextUid: cells.length, sortMode: "manual" });

/** The other tab saving `value`: the browser stores it, then tells every other tab. */
const otherTabSaves = (value: string): void => {
  localStorage.setItem("grid_v2", value);
  window.dispatchEvent(new StorageEvent("storage", { key: "grid_v2", newValue: value, storageArea: localStorage }));
};

const storedSessions = (): unknown[] => {
  const saved: unknown = JSON.parse(localStorage.getItem("grid_v2") ?? "{}");
  const cells = typeof saved === "object" && saved !== null && "cells" in saved && Array.isArray(saved.cells) ? saved.cells : [];
  return cells.map((cell: unknown) => (typeof cell === "object" && cell !== null && "session" in cell ? cell.session : undefined));
};

let unplaced: Array<Record<string, unknown>> = [];
beforeEach(async () => {
  await router.push("/terminals");
  await flushPromises();
  localStorage.clear();
  unplaced = [];
  globalThis.fetch = vi.fn(async (url: string | URL | Request) => {
    const body = String(url).includes("/api/sessions/unplaced") ? { sessions: unplaced } : { cwd: "/w", home: "/w", cwdPresets: [], launchers: [] };
    return new Response(JSON.stringify(body), { status: 200 });
  });
});

const GridView = (await import("../../../src/components/GridView.vue")).default;
const CellsStub = { name: "TerminalGrid", props: ["cells"], template: "<div />" };

const mountGrid = async () => {
  const w = mount(GridView, { global: { stubs: { TerminalGrid: CellsStub, AppToolbar: true, SettingsModal: true } } });
  await flushPromises();
  return w;
};

describe("GridView and a layout another tab saves (#4091)", () => {
  it("keeps the other tab's cell when this tab then adopts a session of its own", async () => {
    localStorage.setItem("grid_v2", layout([{ id: CELL_ID.mine, session: MINE }]));
    await mountGrid();
    otherTabSaves(
      layout([
        { id: CELL_ID.mine, session: MINE },
        { id: CELL_ID.theirs, session: THEIRS },
      ]),
    );
    await flushPromises();

    unplaced = [{ id: ADOPTED, agent: "claude", cwd: "/w" }];
    pubsub.push("sessions", { id: ADOPTED, working: false, event: "created" });
    await flushPromises();

    expect(storedSessions()).toEqual([MINE, THEIRS, ADOPTED]);
  });

  it("shows the other tab's cell, keeping this tab's cell where it was", async () => {
    localStorage.setItem("grid_v2", layout([{ id: CELL_ID.mine, session: MINE }]));
    const w = await mountGrid();
    const before = w.findComponent(CellsStub).props("cells")[0];
    otherTabSaves(
      layout([
        { id: CELL_ID.mine, session: MINE },
        { id: CELL_ID.theirs, session: THEIRS },
      ]),
    );
    await flushPromises();

    const cells: Array<{ uid: number; session: string | null }> = w.findComponent(CellsStub).props("cells");
    expect(cells.map((cell) => cell.session).filter(Boolean)).toEqual([MINE, THEIRS]);
    expect(cells[0]?.uid).toBe(before.uid);
  });

  // What the other tab saved is already stored; written back, it would carry this tab's view.
  it("does not write the taken layout back", async () => {
    localStorage.setItem("grid_v2", layout([{ id: CELL_ID.mine, session: MINE }], 0));
    await mountGrid();
    const theirs = layout([
      { id: CELL_ID.mine, session: MINE },
      { id: CELL_ID.theirs, session: THEIRS },
    ]);
    otherTabSaves(theirs);
    await flushPromises();

    expect(localStorage.getItem("grid_v2")).toBe(theirs);
  });

  it("still saves this tab's next change after taking a layout that changed nothing", async () => {
    const same = layout([{ id: CELL_ID.mine, session: MINE }]);
    localStorage.setItem("grid_v2", same);
    await mountGrid();
    otherTabSaves(same);
    await flushPromises();

    unplaced = [{ id: ADOPTED, agent: "claude", cwd: "/w" }];
    pubsub.push("sessions", { id: ADOPTED, working: false, event: "created" });
    await flushPromises();

    expect(storedSessions()).toEqual([MINE, ADOPTED]);
  });
});
