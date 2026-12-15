import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { mount, flushPromises } from "@vue/test-utils";
import { h, type VNode } from "vue";
import TerminalGrid from "../../../src/components/TerminalGrid.vue";
import type { Cell } from "../../../src/components/gridTabs.js";
import { mountRequests } from "../../helpers/mountRequests";
import { rosterRow } from "./rosterRow";

// #4033 step 2, written over the #3238 harness below.
//
// #3238, part 4. A path clicked in a tile's output opens the Files pane beside THAT tile, the way the
// tile's menu would — including moving a pane that sits beside another tile, which saves the pane it
// leaves first. The file is opened only once the pane is rooted on the tile's directory: the pane
// reads a relative path against the root it is on, and the move is asynchronous.
//
// The grid registers the opener on mount; the click reaches it through `openInFilesPane`, which is
// what `tryOpenInPane` calls once the path's own checks have passed.

vi.mock("../../../src/composables/usePubSub", () => ({
  usePubSub: () => ({ subscribe: () => () => {}, onReconnect: () => () => {} }),
}));

const flush = vi.fn(async () => undefined as boolean | undefined);
/** Each `openFile` with the pane's `cwd` AT THAT MOMENT in front: the root the file is read against. */
const openFile = vi.fn<(cwd: string | null, pathRel: string, location: unknown, newTab: boolean) => Promise<void>>(async () => {});

vi.mock("../../../src/components/ReplyFilesStrip.vue", () => ({
  default: { name: "ReplyFilesStrip", props: ["sessionId", "agent", "status"], emits: ["open"], template: '<div class="stub-strip" />' },
}));
vi.mock("../../../src/components/TerminalCell.vue", () => ({
  default: {
    name: "TerminalCell",
    props: ["expanded", "rightPane", "canvasAvailable"],
    emits: ["toggle-expand", "open-files", "toggle-canvas", "open-canvas", "new-here", "session", "cwd", "close", "move", "status"],
    template: '<div class="stub-cell" />',
  },
}));
vi.mock("../../../src/components/CommandCell.vue", () => ({
  default: { name: "CommandCell", props: ["expanded", "command"], emits: ["toggle-expand", "close", "move", "status"], template: "<div />" },
}));
vi.mock("../../../src/components/LauncherCell.vue", () => ({
  default: { name: "LauncherCell", props: ["expanded", "launcher"], emits: ["toggle-expand", "close", "move", "status", "session"], template: "<div />" },
}));
vi.mock("../../../src/components/FilesPane.vue", () => ({
  default: {
    name: "FilesPane",
    props: ["cwd", "requestedPath", "initialState", "canvasTarget", "workspace"],
    emits: ["close", "dirty"],
    setup: (
      props: { cwd: string | null },
      { expose, slots }: { expose: (e: Record<string, unknown>) => void; slots: { title?: () => VNode[]; strip?: () => VNode[] } },
    ) => {
      expose({
        flush,
        reload: () => {},
        snapshot: () => ({ openPath: null, expanded: [] }),
        openFile: (pathRel: string, location: unknown, newTab: boolean) => openFile(props.cwd, pathRel, location, newTab),
      });
      return () => h("div", { class: "stub-files-pane" }, [slots.strip?.(), slots.title?.()]);
    },
  },
}));

const cell = (uid: number, session: string, cwd: string): Cell => ({ uid, id: `test-cell-${uid}`, session, cwd });
const CELLS = [cell(1, "s1", "/work/a"), cell(2, "s2", "/work/b")];
const requests = mountRequests(CELLS.flatMap((c) => c.session ?? []));

const mountGrid = (expandedUid: number | null) =>
  mount(TerminalGrid, {
    props: {
      cells: CELLS,
      expandedUid,
      listRows: [rosterRow(1, { status: "working" })],
      cancelUid: null,
      defaultCwd: "/work",
      presets: [],
      launchers: [],
      home: "/work",
      openSessionIds: [],
      openCwds: [],
      reorderable: false,
      listMode: false,
    },
    attachTo: document.body,
  });
type Grid = ReturnType<typeof mountGrid>;
const strip = (w: Grid) => w.findComponent({ name: "ReplyFilesStrip" });

describe("the last reply's files in the grid's Files pane (#4033)", () => {
  beforeEach(() => {
    localStorage.clear();
    requests.install();
    flush.mockClear();
    flush.mockResolvedValue(undefined);
    openFile.mockClear();
  });
  afterEach(() => {
    document.body.innerHTML = "";
  });

  async function openFilesOnFirst(): Promise<Grid> {
    const w = mountGrid(1);
    w.findAllComponents({ name: "TerminalCell" })[0]?.vm.$emit("open-files");
    await flushPromises();
    return w;
  }

  it("is about the enlarged cell's session, agent and status", async () => {
    const w = await openFilesOnFirst();
    expect(strip(w).props()).toEqual({ sessionId: "s1", agent: "claude", status: "working" });
    w.unmount();
  });

  it("hands the strip idle once only background work is left, so the finished turn is read", async () => {
    const w = await openFilesOnFirst();
    await w.setProps({ listRows: [rosterRow(1, { status: "working", inBackground: true })] });
    expect(strip(w).props("status")).toBe("idle");
    w.unmount();
  });

  it("opens a chip under the cell relative to it, through the pane", async () => {
    const w = await openFilesOnFirst();
    strip(w).vm.$emit("open", "/work/a/docs/x.md");
    await flushPromises();
    expect(openFile).toHaveBeenCalledWith("/work/a", "docs/x.md", undefined, false);
    w.unmount();
  });

  it("opens a chip outside the cell on its own, absolute", async () => {
    const w = await openFilesOnFirst();
    strip(w).vm.$emit("open", "/tmp/out/page.html");
    await flushPromises();
    expect(openFile).toHaveBeenCalledWith("/work/a", "/tmp/out/page.html", undefined, false);
    w.unmount();
  });

  it("shows no session while the pane could not leave the cell it is on", async () => {
    const w = await openFilesOnFirst();
    flush.mockResolvedValueOnce(false);
    await w.setProps({ expandedUid: 2 });
    await flushPromises();
    expect(w.findComponent({ name: "FilesPane" }).props("cwd")).toBe("/work/a");
    expect(strip(w).props("sessionId")).toBeNull();
    w.unmount();
  });

  it("retries the refused move when Files is asked for again on the enlarged cell (#4065)", async () => {
    const w = await openFilesOnFirst();
    flush.mockResolvedValueOnce(false);
    await w.setProps({ expandedUid: 2 });
    await flushPromises();
    w.findAllComponents({ name: "TerminalCell" })[1]?.vm.$emit("open-files");
    await flushPromises();
    expect(w.findComponent({ name: "FilesPane" }).props("cwd")).toBe("/work/b");
    expect(strip(w).props("sessionId")).toBe("s2");
    w.unmount();
  });
});
