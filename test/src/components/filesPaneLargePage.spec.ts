import { describe, it, expect, vi, beforeEach, afterEach, type MockInstance } from "vitest";
import { mount, flushPromises, type VueWrapper } from "@vue/test-utils";
import { fakeCmEditor } from "../../helpers/cmEditorDouble";
import { HTML_LINK_FROM_FRAME } from "../../../common/htmlLinkMessage";
import FilesPane from "../../../src/components/FilesPane.vue";
import type { PaneTarget } from "../../../common/paneCommand";

// #4033. An HTML page past the edit cap shows in its Preview alone, when the server says on the 413 that
// the page route will serve it. `unpreviewable` stays set under it, so the empty buffer behind the
// Preview can never be written.
const fakeEditor = fakeCmEditor("");
const channels = new Map<string, () => void>();
vi.mock("../../../src/composables/usePubSub", () => ({
  usePubSub: () => ({
    subscribe: (channel: string, listener: () => void) => {
      channels.set(channel, listener);
      return () => channels.delete(channel);
    },
    onReconnect: () => () => {},
  }),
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
  /** The page-route URL the 413 carries, which the server gives only for the file it refused. */
  pageUrl: string | null;
  /** Text reads of these paths wait until `release` is called. */
  held: Map<string, () => void>;
  writes: string[];
  /** The stat revision the 413 carries for a file too large to hash; null for a server that sends none. */
  revision: string | null;
}

const reply = (status: number, body: unknown) => ({ ok: status < 300, status, json: async () => body });

function serve(): Server {
  const server: Server = { tooLarge: new Set(), missing: new Set(), pageUrl: PAGE_URL, held: new Map(), writes: [], revision: null };
  globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
    const url = new URL(String(input), "https://x");
    const path = url.searchParams.get("path") ?? "";
    if (url.pathname.includes("/write")) server.writes.push(path);
    if (url.pathname.includes("/list")) return reply(200, { entries: [] });
    if (url.pathname.endsWith("/backups")) return reply(200, { backups: [] });
    const reads = url.pathname.includes("/text") || url.pathname.includes("/version");
    if (reads && server.tooLarge.has(path))
      return reply(TOO_LARGE, {
        error: "file too large to edit",
        ...(server.pageUrl === null ? {} : { pageUrl: server.pageUrl }),
        ...(server.revision === null ? {} : { revision: server.revision }),
      });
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
const hasReload = (vm: unknown): vm is { reload: () => Promise<void> } =>
  typeof vm === "object" && vm !== null && "reload" in vm && typeof vm.reload === "function";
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

  it("opens a link the page hands over", async () => {
    vi.stubGlobal("navigator", { ...navigator, userActivation: { isActive: true } });
    const w = await mountOn("report.html");
    const source = w.find<HTMLIFrameElement>("iframe").element.contentWindow;
    const href = "https://example.com/";
    window.dispatchEvent(new MessageEvent("message", { data: { source: HTML_LINK_FROM_FRAME, kind: "open", href }, source }));
    expect(open).toHaveBeenCalledWith(href, "_blank", "noopener,noreferrer");
    vi.unstubAllGlobals();
  });

  // #4059. Too large to hash, so the 413's stat revision rides on the page's URL: a rewrite draws again.
  it("draws a rewritten page again, by the revision the server gave", async () => {
    server.revision = "s:1:3000000:9";
    const w = await mountOn("report.html");
    expect(frame(w).attributes("src")).toBe(`${PAGE_URL}?v=${encodeURIComponent("s:1:3000000:9")}`);

    server.revision = "s:2:3100000:9";
    if (!hasReload(w.vm)) throw new Error("FilesPane exposes no reload");
    await w.vm.reload();
    await flushPromises();
    expect(frame(w).attributes("src")).toBe(`${PAGE_URL}?v=${encodeURIComponent("s:2:3100000:9")}`);
  });

  // #4059. Rewritten small enough to edit, the page the reader was looking at stays up, at its new
  // version, rather than the pane dropping to its source.
  it("keeps showing the page when a rewrite brings it under the edit cap", async () => {
    const w = await mountOn("report.html");
    expect(frameShown(w)).toBe(true);

    server.tooLarge.delete("report.html");
    channels.get("plugin:html:file:/proj/report.html")?.();
    await flushPromises();

    expect(frameShown(w)).toBe(true);
    expect(frame(w).attributes("src")).toContain("report.html");
    expect(frame(w).attributes("src")).not.toBe(PAGE_URL);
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

  // The server gives no URL where the page route would serve another file, or none: a root it
  // refuses, a name it cannot address, a file it cannot read. Nor is a URL off that route drawn.
  it.each([
    ["the server gives no page URL (a root it refuses, a name it cannot address, an unreadable page)", null],
    ["the URL is not the page route's", "/api/files/raw?cwd=%2Fproj&path=report.html"],
  ])("keeps the panel when %s", async (_case, pageUrl) => {
    server.pageUrl = pageUrl;
    const w = await mountOn("report.html");

    expect(panel(w).text()).toContain("file too large to edit");
    expect(frameShown(w)).toBe(false);
    expect(w.find('[data-testid="files-preview-tab"]').exists()).toBe(false);
  });

  // A re-root tears the pane down in place: the URL must not outlive it and open the old root's page.
  it("drops the page's URL when the pane is re-rooted", async () => {
    const w = await mountOn("report.html");
    await w.setProps({ cwd: "/other", initialState: { tabs: [], activePath: null, expanded: [] } });
    if (!hasReload(w.vm)) throw new Error("the pane exposes no reload");
    await w.vm.reload();
    await flushPromises();

    expect(w.find('[data-testid="files-preview-tab"]').exists()).toBe(false);
    expect(frame(w).attributes("src")).toBe("");
  });

  // The server named the file it read; a URL the pane built from its own root could name another.
  it("draws and opens the URL the server gave, not one built from the pane's root", async () => {
    const served = "/api/files/page/%2Fserved/report.html";
    server.pageUrl = served;
    const w = await mountOn("report.html", [], null);
    await w.get('[data-testid="files-preview-tab"]').trigger("click");

    expect(frame(w).attributes("src")).toBe(served);
    expect(open).toHaveBeenCalledWith(served, "_blank", "noopener,noreferrer");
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
