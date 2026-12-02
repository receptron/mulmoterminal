// `apps-open` (#3741): the grid opens the named cell's Canvas, then asks for its Apps list — only
// when that request put the Canvas on that cell.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { mount, flushPromises } from "@vue/test-utils";
import TerminalGrid from "../../../src/components/TerminalGrid.vue";
import { canvasAppsRequests, takeCanvasAppsRequest } from "../../../src/composables/canvasAppsRequest";
import type { Cell } from "../../../src/components/gridTabs.js";

vi.mock("../../../src/composables/usePubSub", () => ({
  usePubSub: () => ({
    subscribe: () => () => {},
    onReconnect: () => () => {},
  }),
}));
vi.mock("../../../src/components/TerminalCell.vue", () => ({
  default: { name: "TerminalCell", props: ["expanded"], template: '<div class="stub-cell" />' },
}));
vi.mock("../../../src/components/GuiPanel.vue", () => ({ default: { name: "GuiPanel", props: ["sessionId", "host", "unavailable"], template: "<div />" } }));

const SESSION = "0b8f0a0e-7c55-4c1e-9e0a-3f1d2c4b5a69";

beforeEach(() => {
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }));
  localStorage.clear();
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => {
      return { ok: true, status: 200, json: async () => ({ groups: [] }) };
    }),
  );
});

const cellOn = (uid: number, remoteHost: string | undefined): Cell => ({
  uid,
  id: `test-cell-${uid}`,
  session: SESSION,
  cwd: "/srv/project",
  ...(remoteHost ? { remoteHost } : {}),
});

const mountEnlarged = (remoteHost: string | undefined, cells: Cell[] = [cellOn(1, remoteHost)], expandedUid: number | null = 1) => {
  return mount(TerminalGrid, {
    props: {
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
    },
  });
};

const drain = () => {
  while (takeCanvasAppsRequest());
};

describe("apps-open", () => {
  it("opens the enlarged cell's Canvas and asks for its Apps list once", async () => {
    drain();
    const grid = mountEnlarged(undefined);
    await flushPromises();
    const before = canvasAppsRequests.value;
    expect(grid.vm.runCellAction("apps-open", 1)).toBe(true);
    await flushPromises();
    expect(grid.findComponent({ name: "GuiPanel" }).exists()).toBe(true);
    expect(canvasAppsRequests.value).toBe(before + 1);
  });

  it("is refused on a remote cell and asks for nothing", async () => {
    drain();
    const grid = mountEnlarged("lx");
    await flushPromises();
    const before = canvasAppsRequests.value;
    expect(grid.vm.runCellAction("apps-open", 1)).toBe(false);
    await flushPromises();
    expect(canvasAppsRequests.value).toBe(before);
  });
});
