import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { mount, flushPromises } from "@vue/test-utils";
import { h, type VNode } from "vue";
import TerminalGrid from "../../../src/components/TerminalGrid.vue";
import type { Cell } from "../../../src/components/gridTabs.js";
import { openInFilesPane } from "../../../src/composables/filesPaneOpener";
import { requestGridCellAction } from "../../../src/composables/useGridCellAction";
import { setFileLinkOpensPane } from "../../../src/composables/fileLinkOpensPane";
import { mountRequests } from "../../helpers/mountRequests";
import { rosterRow } from "./rosterRow";

// A move of the Files pane that a failed save refused leaves the pane where it was. Asking for Files
// again on the cell it should be on retries that move as the move itself: the old cell's tree stays
// the old cell's, and the new cell's directory, host and tree arrive together. A request made while a
// move is still saving waits for that move instead of saving again.

vi.mock("../../../src/composables/usePubSub", () => ({
  usePubSub: () => ({ subscribe: () => () => {}, onReconnect: () => () => {} }),
}));

const flush = vi.fn<() => Promise<boolean | undefined>>(async () => undefined);
/** Each `openFile` with the pane's `cwd` at that moment: the root the file is read against. */
const openFile = vi.fn<(cwd: string | null, pathRel: string) => Promise<void>>(async () => {});
const reload = vi.fn();

vi.mock("../../../src/components/ReplyFilesStrip.vue", () => ({
  default: { name: "ReplyFilesStrip", props: ["sessionId", "agent", "status"], emits: ["open", "shown"], template: "<div />" },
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
    props: ["cwd", "host", "initialState", "canvasTarget", "workspace"],
    emits: ["close", "dirty", "closing"],
    setup: (props: { cwd: string | null }, { expose, slots }: { expose: (e: Record<string, unknown>) => void; slots: { strip?: () => VNode[] } }) => {
      expose({
        flush,
        reload,
        // The tree a cell had, told apart by the root it was taken on.
        snapshot: () => ({ tabs: [], activePath: `${props.cwd}/open.md`, expanded: [] }),
        openFile: (pathRel: string) => openFile(props.cwd, pathRel),
      });
      return () => h("div", { class: "stub-files-pane" }, [slots.strip?.()]);
    },
  },
}));

const cell = (uid: number, session: string, cwd: string, remoteHost?: string): Cell => ({
  uid,
  id: `test-cell-${uid}`,
  session,
  cwd,
  ...(remoteHost ? { remoteHost } : {}),
});
const FIRST = cell(1, "s1", "/work/a");
const SECOND = cell(2, "s2", "/work/b");
const LOCAL = [FIRST, SECOND];
const requests = mountRequests(["s1", "s2"]);

const mountGrid = (expandedUid: number | null, cells: Cell[] = LOCAL) =>
  mount(TerminalGrid, {
    props: {
      cells,
      expandedUid,
      listRows: [rosterRow(1), rosterRow(2)],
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
const pane = (w: Grid) => w.findComponent({ name: "FilesPane" });
const askFiles = async (w: Grid, index: number) => {
  w.findAllComponents({ name: "TerminalCell" })[index]?.vm.$emit("open-files");
  await flushPromises();
};
const click = (cwd: string, pathRel: string, session: string) => openInFilesPane(cwd, pathRel, undefined, false, session);
/** A save that answers when told to. */
const pendingSave = () => {
  let answer: (saved: boolean | undefined) => void = () => {};
  flush.mockReturnValueOnce(new Promise<boolean | undefined>((resolve) => (answer = resolve)));
  return (saved: boolean | undefined) => answer(saved);
};

/** Files open on the first cell, then a move to the second that a failed save refused. */
async function refusedMove(cells: Cell[] = LOCAL): Promise<Grid> {
  const w = mountGrid(1, cells);
  await askFiles(w, 0);
  flush.mockResolvedValueOnce(false);
  await w.setProps({ expandedUid: 2 });
  await flushPromises();
  expect(pane(w).props("cwd")).toBe("/work/a");
  return w;
}

describe("asking for Files again after a refused move (#4075)", () => {
  beforeEach(() => {
    localStorage.clear();
    requests.install();
    flush.mockReset();
    flush.mockResolvedValue(undefined);
    openFile.mockClear();
    setFileLinkOpensPane(true);
  });
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("moves the pane to the enlarged cell once the save succeeds", async () => {
    const w = await refusedMove();
    await askFiles(w, 1);
    expect(pane(w).props("cwd")).toBe("/work/b");
    expect(pane(w).props("host")).toBeNull();
    w.unmount();
  });

  it("files the old cell's tree under the old cell, and gives the new cell none of it", async () => {
    const w = await refusedMove();
    await askFiles(w, 1);
    expect(pane(w).props("initialState")).toBeNull();
    await w.setProps({ expandedUid: 1 });
    await flushPromises();
    expect(pane(w).props("cwd")).toBe("/work/a");
    expect(pane(w).props("initialState")).toMatchObject({ activePath: "/work/a/open.md" });
    w.unmount();
  });

  it("takes the new cell's host with its directory, even when the two paths are the same", async () => {
    const w = await refusedMove([cell(1, "s1", "/work/a", "box"), cell(2, "s2", "/work/a")]);
    expect(pane(w).props("host")).toBe("box");
    await askFiles(w, 1);
    expect(pane(w).props("cwd")).toBe("/work/a");
    expect(pane(w).props("host")).toBeNull();
    w.unmount();
  });

  it("stays put when the save fails again", async () => {
    const w = await refusedMove();
    flush.mockResolvedValue(false);
    await askFiles(w, 1);
    expect(pane(w).props("cwd")).toBe("/work/a");
    w.unmount();
  });

  it("opens a file clicked beside a tile exactly once, after the retried move lands", async () => {
    const w = mountGrid(null);
    await askFiles(w, 0);
    flush.mockResolvedValueOnce(false);
    expect(click("/work/b", "first.md", "s2")).toBe(true);
    await flushPromises();
    expect(pane(w).props("cwd")).toBe("/work/a");
    expect(openFile).not.toHaveBeenCalled();
    const save = pendingSave();
    expect(click("/work/b", "notes.md", "s2")).toBe(true);
    await flushPromises();
    save(true);
    await flushPromises();
    await flushPromises();
    expect(pane(w).props("cwd")).toBe("/work/b");
    expect(openFile.mock.calls).toEqual([["/work/b", "notes.md"]]);
    w.unmount();
  });

  it("does not cut short a move still saving: a click made meanwhile opens once it lands", async () => {
    const w = mountGrid(null);
    await askFiles(w, 0);
    const save = pendingSave();
    // Answers a second save, should anything start one while the first is pending.
    const second = pendingSave();
    await w.setProps({ cells: [cell(1, "s1", "/work/new"), SECOND] });
    await flushPromises();
    expect(click("/work/new", "notes.md", "s1")).toBe(true);
    await flushPromises();
    save(true);
    await flushPromises();
    second(true);
    await flushPromises();
    await flushPromises();
    expect(pane(w).props("cwd")).toBe("/work/new");
    expect(openFile.mock.calls).toEqual([["/work/new", "notes.md"]]);
    w.unmount();
  });

  it("moves the pane from the Files shortcut or palette pick on the enlarged cell", async () => {
    const w = await refusedMove();
    requestGridCellAction("cell-test-cell-2", "pane-files");
    await flushPromises();
    expect(pane(w).exists()).toBe(true);
    expect(pane(w).props("cwd")).toBe("/work/b");
    w.unmount();
  });

  it("still retries after an older move's save lands behind a newer move that was refused", async () => {
    const w = mountGrid(1);
    await askFiles(w, 0);
    const older = pendingSave();
    const newer = pendingSave();
    await w.setProps({ expandedUid: 2 });
    await flushPromises();
    await w.setProps({ cells: [FIRST, cell(2, "s2", "/work/b2")] });
    await flushPromises();
    newer(false);
    await flushPromises();
    older(true);
    await flushPromises();
    expect(pane(w).props("cwd")).toBe("/work/a");
    await askFiles(w, 1);
    expect(pane(w).props("cwd")).toBe("/work/b2");
    w.unmount();
  });

  it("opens a file asked for at the newest directory once that move lands, not when an older one ends", async () => {
    const w = mountGrid(null);
    await askFiles(w, 0);
    const toX = pendingSave();
    const toY = pendingSave();
    await w.setProps({ cells: [cell(1, "s1", "/work/x"), SECOND] });
    await flushPromises();
    await w.setProps({ cells: [cell(1, "s1", "/work/y"), SECOND] });
    await flushPromises();
    expect(click("/work/y", "notes.md", "s1")).toBe(true);
    await flushPromises();
    toX(true);
    await flushPromises();
    expect(openFile).not.toHaveBeenCalled();
    toY(true);
    await flushPromises();
    await flushPromises();
    expect(openFile.mock.calls).toEqual([["/work/y", "notes.md"]]);
    w.unmount();
  });

  it("opens nothing when the cell moved on to another directory before the move landed", async () => {
    const w = mountGrid(null);
    await askFiles(w, 0);
    const toX = pendingSave();
    await w.setProps({ cells: [cell(1, "s1", "/work/x"), SECOND] });
    await flushPromises();
    expect(click("/work/x", "notes.md", "s1")).toBe(true);
    await flushPromises();
    const toY = pendingSave();
    await w.setProps({ cells: [cell(1, "s1", "/work/y"), SECOND] });
    await flushPromises();
    toY(true);
    await flushPromises();
    toX(true);
    await flushPromises();
    await flushPromises();
    expect(pane(w).props("cwd")).toBe("/work/y");
    expect(openFile).not.toHaveBeenCalled();
    w.unmount();
  });

  it.each([
    ["the cell's own Files entrance", (w: Grid) => askFiles(w, 1)],
    ["the Files shortcut", () => (requestGridCellAction("cell-test-cell-2", "pane-files"), flushPromises())],
  ])("saves once when %s is used on the cell a move is still saving towards", async (_how, ask) => {
    const w = mountGrid(1);
    await askFiles(w, 0);
    const save = pendingSave();
    await w.setProps({ expandedUid: 2 });
    await flushPromises();
    await ask(w);
    expect(flush).toHaveBeenCalledTimes(1);
    save(true);
    await flushPromises();
    expect(pane(w).props("cwd")).toBe("/work/b");
    w.unmount();
  });

  it("retries a move to a new host when only the host changed", async () => {
    const w = mountGrid(1);
    await askFiles(w, 0);
    flush.mockResolvedValueOnce(false);
    await w.setProps({ cells: [cell(1, "s1", "/work/a", "box"), SECOND] });
    await flushPromises();
    expect(pane(w).props("host")).toBeNull();
    await askFiles(w, 0);
    expect(pane(w).props("host")).toBe("box");
    expect(pane(w).props("cwd")).toBe("/work/a");
    w.unmount();
  });

  it.each([
    ["directory", cell(2, "s2", "/work/y")],
    ["host", cell(2, "s2", "/work/b", "box")],
  ])("opens nothing beside a tile whose %s changed while the pane it left was saving", async (_what, moved) => {
    const w = mountGrid(null);
    await askFiles(w, 0);
    const save = pendingSave();
    expect(click("/work/b", "notes.md", "s2")).toBe(true);
    await flushPromises();
    await w.setProps({ cells: [FIRST, moved] });
    await flushPromises();
    save(true);
    await flushPromises();
    await flushPromises();
    expect(openFile).not.toHaveBeenCalled();
    w.unmount();
  });

  it("does not hand a cell the tree it had on another host", async () => {
    const w = mountGrid(1, [cell(1, "s1", "/work/a", "box"), SECOND]);
    await askFiles(w, 0);
    await w.setProps({ cells: [FIRST, SECOND] });
    await flushPromises();
    expect(pane(w).props("host")).toBeNull();
    expect(pane(w).props("initialState")).toBeNull();
    w.unmount();
  });

  it("still saves before closing Files on a cell whose move was refused", async () => {
    const w = mountGrid(1);
    await askFiles(w, 0);
    flush.mockResolvedValueOnce(false);
    await w.setProps({ cells: [cell(1, "s1", "/work/new"), SECOND] });
    await flushPromises();
    flush.mockClear();
    flush.mockResolvedValueOnce(false);
    requestGridCellAction("cell-test-cell-1", "pane-files");
    await flushPromises();
    expect(flush).toHaveBeenCalled();
    expect(pane(w).exists()).toBe(true);
    w.unmount();
  });

  it("opens only the newer of two clicks beside a tile when the older one's save answers last", async () => {
    const w = mountGrid(null);
    await askFiles(w, 0);
    const olderSave = pendingSave();
    expect(click("/work/b", "old.md", "s2")).toBe(true);
    await flushPromises();
    expect(click("/work/b", "new.md", "s2")).toBe(true);
    await flushPromises();
    olderSave(true);
    await flushPromises();
    await flushPromises();
    expect(openFile.mock.calls).toEqual([["/work/b", "new.md"]]);
    w.unmount();
  });

  it("opens nothing in another cell that took the pane at the same directory", async () => {
    const SHARED_A = cell(1, "s1", "/shared");
    const SHARED_B = cell(2, "s2", "/shared");
    const w = mountGrid(null, [SHARED_A, SHARED_B, cell(3, "s3", "/work/c")]);
    await askFiles(w, 2);
    flush.mockResolvedValueOnce(undefined);
    const moveToA = pendingSave();
    expect(click("/shared", "notes.md", "s1")).toBe(true);
    await flushPromises();
    await askFiles(w, 1);
    await flushPromises();
    moveToA(true);
    await flushPromises();
    await flushPromises();
    expect(openFile).not.toHaveBeenCalled();
    w.unmount();
  });

  it("retries a refused directory change on the tiled grid when a file there is clicked", async () => {
    const w = mountGrid(null);
    await askFiles(w, 0);
    flush.mockResolvedValueOnce(false);
    await w.setProps({ cells: [cell(1, "s1", "/work/a2"), SECOND] });
    await flushPromises();
    expect(pane(w).props("cwd")).toBe("/work/a");
    flush.mockClear();
    expect(click("/work/a2", "notes.md", "s1")).toBe(true);
    await flushPromises();
    await flushPromises();
    expect(flush).toHaveBeenCalledTimes(1);
    expect(pane(w).props("cwd")).toBe("/work/a2");
    expect(pane(w).props("initialState")).toBeNull();
    expect(openFile.mock.calls).toEqual([["/work/a2", "notes.md"]]);
    w.unmount();
  });

  it("moves the pane to another cell at the same directory, keeping each cell's tree its own", async () => {
    const w = await refusedMove([cell(1, "s1", "/work/a"), cell(2, "s2", "/work/a")]);
    reload.mockClear();
    await askFiles(w, 1);
    expect(reload).toHaveBeenCalledTimes(1);
    await w.setProps({ expandedUid: 1 });
    await flushPromises();
    expect(pane(w).props("initialState")).toMatchObject({ activePath: "/work/a/open.md" });
    w.unmount();
  });
});

describe("a Files pane showing the server's default folder", () => {
  beforeEach(() => {
    localStorage.clear();
    requests.install();
    flush.mockReset();
    flush.mockResolvedValue(undefined);
    reload.mockClear();
  });
  afterEach(() => {
    document.body.innerHTML = "";
  });

  const ROOTLESS: Cell = { uid: 1, id: "test-cell-1", session: "s1", cwd: null };
  const openRootless = async (): Promise<Grid> => {
    const w = mountGrid(1, [ROOTLESS, SECOND]);
    await w.setProps({ defaultCwd: null });
    await askFiles(w, 0);
    expect(pane(w).props("cwd")).toBeNull();
    expect(reload).not.toHaveBeenCalled();
    return w;
  };

  it("is saved and read again once its cell reports a directory", async () => {
    const w = await openRootless();
    await w.setProps({ cells: LOCAL });
    await flushPromises();
    expect(flush).toHaveBeenCalledOnce();
    expect(pane(w).props("cwd")).toBe("/work/a");
    expect(reload).toHaveBeenCalledOnce();
    w.unmount();
  });

  it("stays where it is while its file cannot be saved, and moves when Files is asked for again", async () => {
    const w = await openRootless();
    flush.mockResolvedValueOnce(false);
    await w.setProps({ cells: LOCAL });
    await flushPromises();
    expect(pane(w).props("cwd")).toBeNull();
    expect(reload).not.toHaveBeenCalled();
    await askFiles(w, 0);
    expect(flush).toHaveBeenCalledTimes(2);
    expect(pane(w).props("cwd")).toBe("/work/a");
    expect(reload).toHaveBeenCalledOnce();
    w.unmount();
  });
});
