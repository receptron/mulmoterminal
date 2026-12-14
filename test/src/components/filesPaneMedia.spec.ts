import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { mount, flushPromises, type VueWrapper } from "@vue/test-utils";
import { fakeCmEditor } from "../../helpers/cmEditorDouble";
import FilesPane from "../../../src/components/FilesPane.vue";

// #2674. A PDF, a video and a sound are drawn from the raw route instead of being read as text, and
// a file too large to edit still offers Open in OS rather than a dead end.
const fakeEditor = fakeCmEditor("");
vi.mock("../../../src/composables/usePubSub", () => ({
  usePubSub: () => ({ subscribe: () => () => {}, onReconnect: () => () => {} }),
}));
vi.mock("../../../src/components/cmEditor", async (orig) => {
  const actual = await orig<typeof import("../../../src/components/cmEditor")>();
  return { ...actual, createEditor: () => fakeEditor };
});

interface Fs {
  /** Paths over the server's edit cap: the text and version routes answer 413. */
  tooLarge: Set<string>;
  textReads: string[];
  writes: string[];
}

function mockFs(): Fs {
  const fs: Fs = { tooLarge: new Set(), textReads: [], writes: [] };
  globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
    const url = new URL(String(input), "https://x");
    const path = url.searchParams.get("path") ?? "";
    if (url.pathname.includes("/list")) return { ok: true, json: async () => ({ entries: [] }) };
    if (url.pathname.endsWith("/backups")) return { ok: true, json: async () => ({ backups: [] }) };
    if (url.pathname.includes("/text")) fs.textReads.push(path);
    if (url.pathname.includes("/write")) fs.writes.push(path);
    const reads = url.pathname.includes("/text") || url.pathname.includes("/version");
    if (reads && fs.tooLarge.has(path)) return { ok: false, status: 413, json: async () => ({ error: "file too large to edit" }) };
    if (url.pathname.includes("/version")) return { ok: true, json: async () => ({ version: "v7" }) };
    return { ok: true, json: async () => ({ text: `text of ${path}`, version: "v1" }) };
  }) as unknown as typeof fetch;
  return fs;
}

async function mountOn(path: string, others: string[] = []): Promise<VueWrapper> {
  const tabs = [path, ...others].map((tab) => ({ path: tab }));
  const w = mount(FilesPane, { props: { cwd: "/proj", initialState: { tabs, activePath: path, expanded: [] } }, attachTo: document.body });
  await flushPromises();
  return w;
}

describe("the Files pane draws a PDF, a video and a sound (#2674)", () => {
  let fs: Fs;
  beforeEach(() => {
    fs = mockFs();
  });
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("shows a PDF in a frame on the raw route, never reading it as text", async () => {
    const w = await mountOn("docs/paper.pdf");

    const frame = w.find('[data-testid="files-pdf"]');
    expect(frame.attributes("src")).toBe("/api/files/raw?cwd=%2Fproj&path=docs%2Fpaper.pdf&v=v7");
    // The raw route leaves a PDF unsandboxed for WebKit, and a frame attribute would undo that.
    expect(frame.attributes("sandbox")).toBeUndefined();
    expect(fs.textReads).toEqual([]);
    expect(w.find('[data-testid="files-open-in-os"]').exists()).toBe(true);
    expect(w.findAll("button").some((b) => b.text() === "Preview")).toBe(false);
  });

  // Over the edit cap the version route answers 413 as well; the file still shows, with no version.
  it.each([
    ["scan.pdf", "files-pdf"],
    ["recording.mp4", "files-video"],
    ["memo.m4a", "files-audio"],
  ])("draws %s over the edit cap", async (path, testid) => {
    fs.tooLarge.add(path);
    const w = await mountOn(path);

    expect(w.find(`[data-testid="${testid}"]`).attributes("src")).toBe(`/api/files/raw?cwd=%2Fproj&path=${path}`);
    expect(w.find('[data-testid="files-error"]').exists()).toBe(false);
  });

  it.each([
    ["clip.webm", "files-video"],
    ["song.mp3", "files-audio"],
  ])("gives %s player controls", async (path, testid) => {
    const w = await mountOn(path);
    expect(w.find(`[data-testid="${testid}"]`).attributes("controls")).toBeDefined();
    expect(w.find('[data-testid="files-image"]').exists()).toBe(false);
  });

  // It used to be an error with nothing to press: 413 threw where 415 offered the button.
  it("offers Open in OS for a file too large to edit", async () => {
    fs.tooLarge.add("huge.log");
    const w = await mountOn("huge.log");

    expect(w.find('[data-testid="files-error"]').exists()).toBe(false);
    expect(w.find('[data-testid="files-unpreviewable"]').text()).toContain("file too large to edit");
    expect(w.find('[data-testid="files-open-in-os"]').exists()).toBe(true);
  });
});

// #4033. A page or an SVG over the edit cap still has its Preview: both are served as bytes, by
// routes with no size cap. The edit guards stay, so the empty buffer behind it cannot be saved.
describe("the Files pane previews a page too large to edit (#4033)", () => {
  let fs: Fs;
  beforeEach(() => {
    fs = mockFs();
  });
  afterEach(() => {
    document.body.innerHTML = "";
  });

  const previewFrame = (w: VueWrapper) => w.find("iframe");
  const isShown = (w: VueWrapper, selector: string): boolean => (w.find(selector).element as HTMLElement).style.display !== "none";

  it.each([
    ["report.html", "/api/files/page/%2Fproj/report.html"],
    ["chart.svg", "/api/files/raw?cwd=%2Fproj&path=chart.svg"],
  ])("shows %s in its Preview, with no editor and no way into one", async (path, src) => {
    fs.tooLarge.add(path);
    const w = await mountOn(path);

    expect(previewFrame(w).attributes("src")).toBe(src);
    expect(isShown(w, "iframe")).toBe(true);
    expect(w.find('[data-testid="files-unpreviewable"]').exists()).toBe(false);
    expect(w.findAll("button").some((b) => b.text() === "Edit" || b.text() === "Preview")).toBe(false);
    expect(w.find('[data-testid="files-preview-tab"]').exists()).toBe(true);
    expect(w.find('[data-testid="files-error"]').exists()).toBe(false);
  });

  it("does not save the empty buffer behind the Preview", async () => {
    fs.tooLarge.add("report.html");
    const w = await mountOn("report.html");
    await w.trigger("keydown", { key: "s", metaKey: true });
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "s", metaKey: true, bubbles: true }));
    await flushPromises();

    expect(fs.writes).toEqual([]);
  });

  it("still says why for a Markdown file over the cap, whose Preview is rendered from its text", async () => {
    fs.tooLarge.add("notes.md");
    const w = await mountOn("notes.md");

    expect(w.find('[data-testid="files-unpreviewable"]').text()).toContain("file too large to edit");
    expect(isShown(w, "iframe")).toBe(false);
  });

  const switchTo = async (w: VueWrapper, index: number): Promise<void> => {
    await w.findAll('[data-testid="files-tab"]').at(index)?.trigger("click");
    await flushPromises();
  };

  it("leaves the Preview-only state behind for a page that can be edited", async () => {
    fs.tooLarge.add("report.html");
    const w = await mountOn("report.html", ["small.html"]);
    await switchTo(w, 1);

    expect(isShown(w, "iframe")).toBe(false);
    expect(w.findAll("button").some((b) => b.text() === "Preview")).toBe(true);
  });

  it("leaves it behind for another file too large to edit, which says why", async () => {
    fs.tooLarge.add("report.html").add("huge.log");
    const w = await mountOn("report.html", ["huge.log"]);
    await switchTo(w, 1);

    expect(isShown(w, "iframe")).toBe(false);
    expect(w.find('[data-testid="files-unpreviewable"]').text()).toContain("file too large to edit");
  });
});
