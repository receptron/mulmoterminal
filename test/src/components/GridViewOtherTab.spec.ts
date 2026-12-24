import { describe, it, expect, vi, beforeEach } from "vitest";
import { mount, flushPromises } from "@vue/test-utils";
import { router } from "../../../src/router";

// Two tabs on one grid (#4091). A tab that missed another's write used to save its stale copy over
// it on its next change — an unplaced session adopted on a pub/sub push is the one in the issue. The
// other tab's cell is kept in what is written, and never shown here: a session is held by one tab at
// a time, and showing it would take it from the tab that opened it.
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
    onConnect: () => () => {},
  }),
}));

const MINE = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const THEIRS = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const ADOPTED = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const CELL_ID = { mine: "11111111-1111-4111-8111-111111111111", theirs: "22222222-2222-4222-8222-222222222222" };

const layout = (cells: Array<{ id: string; session: string }>, expanded: number | null = null): string =>
  JSON.stringify({ cells: cells.map((cell, uid) => ({ uid, cwd: "/w", ...cell })), expanded, page: 0, nextUid: cells.length, sortMode: "manual" });

/** The other tab saving `value`. No event reaches this tab: the save itself reads what is stored. */
const otherTabSaves = (value: string): void => localStorage.setItem("grid_v2", value);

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

describe("GridView saving over a layout another tab saved (#4091)", () => {
  it("keeps the other tab's cell when this tab then adopts a session of its own", async () => {
    localStorage.setItem("grid_v2", layout([{ id: CELL_ID.mine, session: MINE }]));
    await mountGrid();
    otherTabSaves(
      layout([
        { id: CELL_ID.mine, session: MINE },
        { id: CELL_ID.theirs, session: THEIRS },
      ]),
    );

    unplaced = [{ id: ADOPTED, agent: "claude", cwd: "/w" }];
    pubsub.push("sessions", { id: ADOPTED, working: false, event: "created" });
    await flushPromises();

    expect(storedSessions()).toEqual([MINE, THEIRS, ADOPTED]);
  });

  it("does not show the other tab's cell, which would take its session from that tab", async () => {
    localStorage.setItem("grid_v2", layout([{ id: CELL_ID.mine, session: MINE }]));
    const w = await mountGrid();
    otherTabSaves(
      layout([
        { id: CELL_ID.mine, session: MINE },
        { id: CELL_ID.theirs, session: THEIRS },
      ]),
    );

    unplaced = [{ id: ADOPTED, agent: "claude", cwd: "/w" }];
    pubsub.push("sessions", { id: ADOPTED, working: false, event: "created" });
    await flushPromises();

    const cells: Array<{ session: string | null }> = w.findComponent(CellsStub).props("cells");
    expect(cells.map((cell) => cell.session).filter(Boolean)).toEqual([MINE, ADOPTED]);
  });

  it("leaves out a cell the other tab closed", async () => {
    localStorage.setItem(
      "grid_v2",
      layout([
        { id: CELL_ID.mine, session: MINE },
        { id: CELL_ID.theirs, session: THEIRS },
      ]),
    );
    await mountGrid();
    otherTabSaves(layout([{ id: CELL_ID.mine, session: MINE }]));

    unplaced = [{ id: ADOPTED, agent: "claude", cwd: "/w" }];
    pubsub.push("sessions", { id: ADOPTED, working: false, event: "created" });
    await flushPromises();

    expect(storedSessions()).toEqual([MINE, ADOPTED]);
  });
});
