import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { mount, flushPromises } from "@vue/test-utils";
import { h, type VNode } from "vue";
import TerminalGrid from "../../../src/components/TerminalGrid.vue";
import { shellLauncher, type Cell } from "../../../src/components/gridTabs.js";
import { mountRequests } from "../../helpers/mountRequests";
import { rosterRow } from "./rosterRow";

// #4065. The enlarged cell's header counts the files its last reply named, through the grid: the grid
// reads them, hands the count to that cell only, and counts a set as seen only once the Files pane's
// strip has reported rendering it for that session while the pane is on screen.

vi.mock("../../../src/composables/usePubSub", () => ({
  usePubSub: () => ({ subscribe: () => () => {}, onReconnect: () => () => {} }),
}));

const flush = vi.fn(async () => undefined as boolean | undefined);

vi.mock("../../../src/components/ReplyFilesStrip.vue", () => ({
  default: { name: "ReplyFilesStrip", props: ["sessionId", "agent", "status"], emits: ["open", "shown"], template: '<div class="stub-strip" />' },
}));
vi.mock("../../../src/components/TerminalCell.vue", () => ({
  default: {
    name: "TerminalCell",
    props: ["expanded", "rightPane", "canvasAvailable", "replyFilesMark"],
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
    emits: ["close", "dirty", "closing"],
    setup: (_props: unknown, { expose, slots }: { expose: (e: Record<string, unknown>) => void; slots: { title?: () => VNode[]; strip?: () => VNode[] } }) => {
      expose({ flush, reload: () => {}, snapshot: () => ({ openPath: null, expanded: [] }), openFile: async () => {} });
      return () => h("div", { class: "stub-files-pane" }, [slots.strip?.(), slots.title?.()]);
    },
  },
}));

const A = ["/work/a/out/page.html", "/work/a/out/clip.mp4"];
const B = ["/work/a/out/summary.html"];
/** What `last-turn-files` answers per session; the requests for it, in order. */
let replyFiles: Record<string, string[]> = {};
let replyReads: string[] = [];

const cell = (uid: number, session: string, cwd: string): Cell => ({ uid, id: `test-cell-${uid}`, session, cwd });
const CELLS = [cell(1, "s1", "/work/a"), cell(2, "s2", "/work/b")];
const requests = mountRequests(CELLS.flatMap((c) => c.session ?? []));

const mountGrid = (expandedUid: number | null, cells: Cell[] = CELLS) =>
  mount(TerminalGrid, {
    props: {
      cells,
      expandedUid,
      listRows: [rosterRow(1, { status: "idle" })],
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
const cellAt = (w: Grid, index: number) => w.findAllComponents({ name: "TerminalCell" })[index];
const markOn = (w: Grid, index: number): unknown => cellAt(w, index)?.props("replyFilesMark");
const strip = (w: Grid) => w.findComponent({ name: "ReplyFilesStrip" });
const openFiles = async (w: Grid, index = 0) => {
  cellAt(w, index)?.vm.$emit("open-files");
  await flushPromises();
};
const stripShows = async (w: Grid, session: string | null, files: string[]) => {
  strip(w).vm.$emit("shown", session, files);
  await flushPromises();
};
const closeFiles = async (w: Grid) => {
  w.findComponent({ name: "FilesPane" }).vm.$emit("closing", Promise.resolve(true));
  await flushPromises();
};

describe("the enlarged cell's mark for its last reply's files (#4065)", () => {
  beforeEach(() => {
    localStorage.clear();
    requests.install();
    const answer = globalThis.fetch;
    replyFiles = { s1: A, s2: B };
    replyReads = [];
    globalThis.fetch = vi.fn(async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
      const url = String(input);
      if (!url.startsWith("/api/transcript/last-turn-files?")) return answer(input, init);
      const session = new URLSearchParams(url.split("?")[1]).get("session") ?? "";
      replyReads.push(session);
      return { ok: true, json: async () => ({ files: replyFiles[session] ?? [] }) } as unknown as Response;
    }) as unknown as typeof fetch;
    flush.mockClear();
    flush.mockResolvedValue(undefined);
  });
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("hands the count to the enlarged cell only", async () => {
    const w = mountGrid(1);
    await flushPromises();
    expect(markOn(w, 0)).toBe(A.length);
    expect(markOn(w, 1)).toBe(0);
    w.unmount();
  });

  it("is not cleared by opening Files, only by the strip rendering those files", async () => {
    const w = mountGrid(1);
    await flushPromises();
    await openFiles(w);
    await stripShows(w, "s1", []);
    expect(markOn(w, 0)).toBe(A.length);
    await stripShows(w, "s1", A);
    expect(markOn(w, 0)).toBe(0);
    w.unmount();
  });

  it("stays cleared once the pane closes, and returns for a reply naming other files", async () => {
    const w = mountGrid(1);
    await flushPromises();
    await openFiles(w);
    await stripShows(w, "s1", A);
    await closeFiles(w);
    expect(markOn(w, 0)).toBe(0);
    replyFiles.s1 = B;
    await w.setProps({ listRows: [rosterRow(1, { status: "working" })] });
    await w.setProps({ listRows: [rosterRow(1, { status: "idle" })] });
    await flushPromises();
    expect(markOn(w, 0)).toBe(B.length);
    w.unmount();
  });

  it("counts files the strip rendered beside a tile as seen when that cell is enlarged", async () => {
    const w = mountGrid(null);
    await flushPromises();
    await openFiles(w);
    await stripShows(w, "s1", A);
    await w.setProps({ expandedUid: 1 });
    await flushPromises();
    expect(markOn(w, 0)).toBe(0);
    w.unmount();
  });

  it("does not count a report for a session the strip is not on screen for", async () => {
    const w = mountGrid(1);
    await flushPromises();
    await openFiles(w);
    flush.mockResolvedValueOnce(false);
    await w.setProps({ expandedUid: 2 });
    await flushPromises();
    expect(strip(w).props("sessionId")).toBeNull();
    await stripShows(w, "s2", B);
    expect(markOn(w, 1)).toBe(B.length);
    w.unmount();
  });

  it("asks nothing for a launcher cell, which has no agent reply", async () => {
    const launcher: Cell = { ...cell(3, "s3", "/work/c"), launcher: shellLauncher() };
    const w = mountGrid(3, [...CELLS, launcher]);
    await flushPromises();
    expect(replyReads).toEqual([]);
    w.unmount();
  });
});
