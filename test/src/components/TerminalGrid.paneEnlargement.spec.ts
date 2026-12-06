import { describe, it, expect, vi, beforeEach } from "vitest";
import { mount, flushPromises } from "@vue/test-utils";
import { h, type VNode } from "vue";
import TerminalGrid from "../../../src/components/TerminalGrid.vue";
import type { Cell } from "../../../src/components/gridTabs.js";

// A cell the grid enlarged from the tiled view only so a pane could show gives the enlargement back
// when that pane closes: left enlarged, the roster stayed beside it and the terminal kept the width
// it had next to the pane. An enlargement the user made, or moved, is theirs and stays.

// One shared registry of live handlers, so the test can publish on a session's channel exactly as
// the server does.
const bus = vi.hoisted(() => new Map<string, Set<(data: unknown) => void>>());
vi.mock("../../../src/composables/usePubSub", () => ({
  usePubSub: () => ({
    subscribe: (channel: string, cb: (data: unknown) => void) => {
      const entry = bus.get(channel) ?? new Set<(data: unknown) => void>();
      entry.add(cb);
      bus.set(channel, entry);
      return () => entry.delete(cb);
    },
    onReconnect: () => () => {},
  }),
}));
const publish = (channel: string, data: unknown) => {
  for (const cb of bus.get(channel) ?? []) cb(data);
};

const typed = vi.hoisted(() => ({ submitText: vi.fn(() => true) }));
vi.mock("../../../src/composables/useTerminalConnections", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../src/composables/useTerminalConnections")>()),
  submitText: typed.submitText,
}));
vi.mock("../../../src/components/TerminalCell.vue", () => ({
  default: {
    name: "TerminalCell",
    props: ["expanded", "rightPane", "canvasAvailable"],
    emits: ["toggle-expand", "open-files", "toggle-canvas", "open-canvas", "toggle-tools", "session", "cwd", "run", "close", "move", "status"],
    template: '<div class="stub-cell" />',
  },
}));
vi.mock("../../../src/components/CommandCell.vue", () => ({
  default: {
    name: "CommandCell",
    props: ["expanded", "command"],
    emits: ["toggle-expand", "close", "move", "status"],
    template: '<div class="stub-command-cell" />',
  },
}));
vi.mock("../../../src/components/LauncherCell.vue", () => ({
  default: {
    name: "LauncherCell",
    props: ["expanded", "launcher"],
    emits: ["toggle-expand", "close", "move", "status", "session"],
    template: '<div class="stub-launcher-cell" />',
  },
}));
vi.mock("../../../src/components/GuiPanel.vue", () => ({
  default: { name: "GuiPanel", props: ["sessionId", "sendTextMessage", "unavailable"], template: '<div class="stub-canvas" />' },
}));
vi.mock("../../../src/components/ToolsPane.vue", () => ({ default: { name: "ToolsPane", props: ["sessionId"], template: '<div class="stub-tools" />' } }));
// The files pane refuses to go while its buffer cannot be saved — the one case where a drawing
// must NOT take the slot. `flush` is re-stubbed per test that cares.
const filesStub = vi.hoisted(() => ({ flush: vi.fn(async () => undefined as boolean | undefined) }));
vi.mock("../../../src/components/FilesPane.vue", () => ({
  default: {
    name: "FilesPane",
    props: ["cwd", "requestedPath", "initialState"],
    emits: ["close", "dirty"],
    setup: (_p: unknown, { expose, slots }: { expose: (e: Record<string, unknown>) => void; slots: { title?: () => VNode[] } }) => {
      expose({ flush: filesStub.flush, reload: () => {}, snapshot: () => ({ openPath: "README.md", expanded: ["src"] }) });
      return () => h("div", { class: "stub-files-pane" }, slots.title?.());
    },
  },
}));

const cell = (uid: number, session: string | null = null): Cell => ({ uid, id: `test-cell-${uid}`, session, cwd: "/work" });

const gridProps = (cells: Cell[], expandedUid: number | null) => ({
  cells,
  expandedUid,
  listRows: [],
  cancelUid: null,
  defaultCwd: "/work",
  presets: [],
  launchers: [],
  home: "/work",
  openSessionIds: [],
  openCwds: [],
  reorderable: false,
  listMode: true,
});
const mountGrid = (cells: Cell[], expandedUid: number | null) => mount(TerminalGrid, { props: gridProps(cells, expandedUid) });
type Grid = ReturnType<typeof mountGrid>;
const toggles = (w: Grid): number[] => (w.emitted("toggle-expand") ?? []).map(([uid]) => uid as number);
// GridView's side of toggle-expand, applied as it is there: at once, the same cell collapsing and
// another being enlarged.
function mountZoomingGrid(cells: Cell[], expandedUid: number | null): Grid {
  const holder: { grid?: Grid } = {};
  const grid: Grid = mount(TerminalGrid, {
    props: { ...gridProps(cells, expandedUid), onToggleExpand: (uid: number) => applyToggle(holder.grid, uid) },
  });
  holder.grid = grid;
  return grid;
}
function applyToggle(grid: Grid | undefined, uid: number): void {
  if (grid) void grid.setProps({ expandedUid: grid.props("expandedUid") === uid ? null : uid });
}
const openCanvas = async (w: Grid, uid: number): Promise<void> => {
  await (w.vm as unknown as { openCanvasFor: (uid: number) => Promise<boolean> }).openCanvasFor(uid);
  await flushPromises();
};
const closeCanvas = async (w: Grid): Promise<void> => {
  w.findComponent({ name: "GuiPanel" }).vm.$emit("close");
  await flushPromises();
};

beforeEach(() => {
  bus.clear();
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }));
  localStorage.clear();
  filesStub.flush.mockReset();
  filesStub.flush.mockResolvedValue(undefined);
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => ({ ok: true, json: async () => ({ groups: ["render"], tools: [] }) })),
  );
});

describe("an enlargement made for a pane", () => {
  it("is given back when the Canvas that made it closes", async () => {
    const w = mountZoomingGrid([cell(1, "s1"), cell(2, "s2")], null);
    await openCanvas(w, 1);
    expect(toggles(w)).toEqual([1]);
    expect(w.props("expandedUid")).toBe(1);

    await closeCanvas(w);
    expect(toggles(w)).toEqual([1, 1]);
  });

  it("is given back by a drawing's or a pane command's enlargement too", async () => {
    const w = mountZoomingGrid([cell(1, "s1")], null);
    (w.vm as unknown as { enlargeForPane: (uid: number) => void }).enlargeForPane(1);
    await flushPromises();
    await openCanvas(w, 1);

    await closeCanvas(w);
    expect(toggles(w)).toEqual([1, 1]);
  });

  it("waits for the last pane: closing the Canvas over the Tools pane leaves it enlarged", async () => {
    const w = mountZoomingGrid([cell(1, "s1")], null);
    await openCanvas(w, 1);
    await (w.vm as unknown as { runCellAction: (action: string, uid: number) => boolean }).runCellAction("pane-tools", 1);
    await flushPromises();
    await openCanvas(w, 1);

    await closeCanvas(w);
    expect(toggles(w)).toEqual([1]);
    w.findComponent({ name: "ToolsPane" }).vm.$emit("close");
    await flushPromises();
    expect(toggles(w)).toEqual([1, 1]);
  });
});

const check = (sessionId: string) => ({ kind: "check", sessionId, cwd: "/work", id: `c-${sessionId}`, title: "Maths", items: [{ label: "Drawn" }] });
const enlargeForPane = async (w: Grid, uid: number): Promise<void> => {
  (w.vm as unknown as { enlargeForPane: (uid: number) => void }).enlargeForPane(uid);
  await flushPromises();
};

describe("an enlargement made for an agent's checklist", () => {
  it("is given back when the checklist is put away", async () => {
    const w = mountZoomingGrid([cell(1, "s1")], null);
    await enlargeForPane(w, 1);
    publish("pane-command", check("s1"));
    await flushPromises();
    expect(w.find('[data-testid="check-card"]').exists()).toBe(true);

    await w.find('[data-testid="check-close-btn"]').trigger("click");
    await flushPromises();
    expect(toggles(w)).toEqual([1, 1]);
  });

  it("is given back when the checklist's answers are sent", async () => {
    const w = mountZoomingGrid([cell(1, "s1")], null);
    await enlargeForPane(w, 1);
    publish("pane-command", check("s1"));
    await flushPromises();
    await w.find('[data-testid="check-ok"]').trigger("click");
    await w.find('[data-testid="check-send"]').trigger("click");
    await flushPromises();
    expect(typed.submitText).toHaveBeenCalled();
    expect(toggles(w)).toEqual([1, 1]);
  });

  it("waits for the checklist: closing the Canvas under it leaves the cell enlarged", async () => {
    const w = mountZoomingGrid([cell(1, "s1")], null);
    await openCanvas(w, 1);
    publish("pane-command", check("s1"));
    await flushPromises();

    await closeCanvas(w);
    expect(toggles(w)).toEqual([1]);
    await w.find('[data-testid="check-close-btn"]').trigger("click");
    await flushPromises();
    expect(toggles(w)).toEqual([1, 1]);
  });
});

describe("an enlargement that is the user's", () => {
  it("stays when the Canvas opened on a cell already enlarged closes", async () => {
    const w = mountGrid([cell(1, "s1")], 1);
    await openCanvas(w, 1);
    await closeCanvas(w);
    expect(toggles(w)).toEqual([]);
  });

  it("stays once the user has moved the zoom, even back to the same cell", async () => {
    const w = mountZoomingGrid([cell(1, "s1"), cell(2, "s2")], null);
    await openCanvas(w, 1);
    await w.setProps({ expandedUid: 2 });
    await w.setProps({ expandedUid: 1 });
    await flushPromises();

    await closeCanvas(w);
    expect(toggles(w)).toEqual([1]);
  });

  it("stays when the grid never applied the pane's enlargement and the user enlarged the cell later", async () => {
    const w = mountGrid([cell(1, "s1")], null);
    (w.vm as unknown as { enlargeForPane: (uid: number) => void }).enlargeForPane(1);
    await flushPromises();
    await w.setProps({ expandedUid: 1 });
    await openCanvas(w, 1);

    await closeCanvas(w);
    expect(toggles(w)).toEqual([1]);
  });
});
