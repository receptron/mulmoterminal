import { describe, it, expect, vi, beforeEach, afterEach, type MockInstance } from "vitest";
import { mount, flushPromises, type VueWrapper } from "@vue/test-utils";
import { fakeCmEditor } from "../../helpers/cmEditorDouble";
import FilesPane from "../../../src/components/FilesPane.vue";
import type { PaneTarget } from "../../../common/paneCommand";

// #4033. An HTML page past the edit cap shows in its Preview alone, when the server says on the 413 that
// the page route will serve it. `unpreviewable` stays set under it, so the empty buffer behind the
// Preview can never be written.
const fakeEditor = fakeCmEditor("");
vi.mock("../../../src/composables/usePubSub", () => ({
  usePubSub: () => ({ subscribe: () => () => {}, onReconnect: () => () => {} }),
}));
vi.mock("../../../src/components/cmEditor", async (orig) => {
  const actual = await orig<typeof import("../../../src/components/cmEditor")>();
  return { ...actual, createEditor: () => fakeEditor };
});

const TOO_LARGE = 413;
const MISSING = 404;
const PAGE_URL = "/api/files/page/%2Fproj/report.html";

interface Server {
  /** Answered 413 by the text and version routes. */
  tooLarge: Set<string>;
  /** Answered 404 by the text route. */
  missing: Set<string>;
  /** Whether the 413 says the page route will serve the file. The server never says so without a root. */
  pageServable: boolean;
  /** Text reads of these paths wait until `release` is called. */
  held: Map<string, () => void>;
  writes: string[];
}

const reply = (status: number, body: unknown) => ({ ok: status < 300, status, json: async () => body });

function serve(): Server {
  const server: Server = { tooLarge: new Set(), missing: new Set(), pageServable: true, held: new Map(), writes: [] };
  globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
    const url = new URL(String(input), "https://x");
    const path = url.searchParams.get("path") ?? "";
    const servable = server.pageServable && url.searchParams.has("cwd");
    if (url.pathname.includes("/write")) server.writes.push(path);
    if (url.pathname.includes("/list")) return reply(200, { entries: [] });
    if (url.pathname.endsWith("/backups")) return reply(200, { backups: [] });
    const reads = url.pathname.includes("/text") || url.pathname.includes("/version");
    if (reads && server.tooLarge.has(path)) return reply(TOO_LARGE, { error: "file too large to edit", ...(servable ? { pageServable: true } : {}) });
    if (url.pathname.includes("/text") && server.missing.has(path)) return reply(MISSING, { error: "not found" });
    if (url.pathname.includes("/text") && server.held.has(path)) await new Promise<void>((resolve) => server.held.set(path, resolve));
    return reply(200, { text: `text of ${path}`, version: "v1" });
  }) as unknown as typeof fetch;
  return server;
}

async function mountOn(path: string, others: string[] = [], cwd: string | null = "/proj"): Promise<VueWrapper> {
  const tabs = [path, ...others].map((tab) => ({ path: tab }));
  const w = mount(FilesPane, {
    props: { cwd, canvasTarget: true, storiesRoots: { workspaces: [], roots: [] }, initialState: { tabs, activePath: path, expanded: [] } },
    global: { stubs: { FilesCanvasView: true } },
    attachTo: document.body,
  });
  await flushPromises();
  return w;
}

const frame = (w: VueWrapper) => w.get("iframe");
const isShown = (element: Element | null): boolean => element instanceof HTMLElement && element.style.display !== "none";
const frameShown = (w: VueWrapper): boolean => isShown(frame(w).element);
// The editor's host is the element right after the frame; the editor itself is a double.
const editorShown = (w: VueWrapper): boolean => isShown(frame(w).element.nextElementSibling);
const panel = (w: VueWrapper) => w.find('[data-testid="files-unpreviewable"]');
const hasToggle = (w: VueWrapper): boolean => w.findAll("button").some((b) => b.text() === "Edit" || b.text() === "Preview");
const pressSave = async (w: VueWrapper): Promise<void> => {
  await w.trigger("keydown", { key: "s", metaKey: true });
  window.dispatchEvent(new KeyboardEvent("keydown", { key: "s", metaKey: true, bubbles: true }));
  await flushPromises();
};
const hasShowFile = (vm: unknown): vm is { showFile: (target: PaneTarget) => Promise<void> } =>
  typeof vm === "object" && vm !== null && "showFile" in vm && typeof vm.showFile === "function";
const clickTab = async (w: VueWrapper, index: number): Promise<void> => {
  await w.findAll('[data-testid="files-tab"]').at(index)?.trigger("click");
  await flushPromises();
};

describe("the Files pane shows a page too large to edit in its Preview alone (#4033)", () => {
  let server: Server;
  let open: MockInstance<typeof window.open>;
  beforeEach(() => {
    server = serve();
    server.tooLarge.add("report.html");
    open = vi.spyOn(window, "open").mockImplementation(() => null);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = "";
  });

  it("draws the page from the page route, with no editor and no way into one", async () => {
    const w = await mountOn("report.html");

    expect(frame(w).attributes("src")).toBe(PAGE_URL);
    expect(frameShown(w)).toBe(true);
    expect(panel(w).exists()).toBe(false);
    expect(hasToggle(w)).toBe(false);
    expect(editorShown(w)).toBe(false);
  });

  it("opens the same page in a tab of its own", async () => {
    const w = await mountOn("report.html");
    await w.get('[data-testid="files-preview-tab"]').trigger("click");

    expect(open).toHaveBeenCalledWith(PAGE_URL, "_blank", "noopener,noreferrer");
  });

  it("does not save the empty buffer behind the Preview", async () => {
    await pressSave(await mountOn("report.html"));
    expect(server.writes).toEqual([]);
  });

  // The page route serves only the workspace and live session directories, and needs a root at all.
  it.each([
    ["the page route refuses the pane's root", "/proj", false],
    ["the pane has no root", null, true],
  ])("keeps the panel when %s", async (_case, cwd, servable) => {
    server.pageServable = servable;
    const w = await mountOn("report.html", [], cwd);

    expect(panel(w).text()).toContain("file too large to edit");
    expect(frameShown(w)).toBe(false);
    expect(w.find('[data-testid="files-preview-tab"]').exists()).toBe(false);
  });

  it.each(["chart.svg", "notes.md"])("keeps the panel for %s, whose Preview's route has a cap of its own", async (path) => {
    server.tooLarge.add(path);
    const w = await mountOn(path);

    expect(panel(w).text()).toContain("file too large to edit");
    expect(frameShown(w)).toBe(false);
  });

  it("hands the pane to the Canvas, without loading the page beneath it as well", async () => {
    const w = await mountOn("report.html");
    await w.get('[data-testid="files-canvas-btn"]').trigger("click");
    await flushPromises();

    expect(frameShown(w)).toBe(false);
    expect(frame(w).attributes("src")).toBe("");
  });

  // An agent's showInPane can turn the Preview on before the Canvas is chosen: the page still stops.
  it("stops the page under the Canvas even with the Preview asked for", async () => {
    const w = await mountOn("report.html");
    if (!hasShowFile(w.vm)) throw new Error("the pane exposes no showFile");
    await w.vm.showFile({ path: "report.html", view: "preview" });
    await flushPromises();
    await w.get('[data-testid="files-canvas-btn"]').trigger("click");
    await flushPromises();

    expect(frame(w).attributes("src")).toBe("");
  });

  it("leaves the state behind for a page that can be edited", async () => {
    const w = await mountOn("report.html", ["small.html"]);
    await clickTab(w, 1);

    expect(frameShown(w)).toBe(false);
    expect(hasToggle(w)).toBe(true);
  });

  it("leaves it behind for another file too large to edit, which says why", async () => {
    server.tooLarge.add("huge.log");
    const w = await mountOn("report.html", ["huge.log"]);
    await clickTab(w, 1);

    expect(frameShown(w)).toBe(false);
    expect(panel(w).text()).toContain("file too large to edit");
  });

  // The guard belongs to the file until another one lands: while a read is out, and when it fails.
  it("keeps the empty buffer guarded while the next file is still being read", async () => {
    server.held.set("small.html", () => {});
    const w = await mountOn("report.html", ["small.html"]);
    await clickTab(w, 1);
    await pressSave(w);

    expect(server.writes).toEqual([]);
    server.held.get("small.html")?.();
    await flushPromises();
    expect(hasToggle(w)).toBe(true);
  });

  it("keeps it guarded when the next file cannot be read", async () => {
    server.missing.add("gone.html");
    const w = await mountOn("report.html", ["gone.html"]);
    await clickTab(w, 1);
    await pressSave(w);

    expect(server.writes).toEqual([]);
    expect(w.find('[data-testid="files-error"]').exists()).toBe(true);
    expect(hasToggle(w)).toBe(false);
  });
});
