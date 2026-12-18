import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { mount, flushPromises } from "@vue/test-utils";
import FilesPane from "../../../src/components/FilesPane.vue";
import { fakeCmEditor } from "../../helpers/cmEditorDouble";

// The right-click menu on a tree row (#1859). What it OFFERS is filesRowActions' job and is
// tested there; this file is about the menu itself — that the gesture is only taken when there
// is something to offer, that the keyboard reaches it, and that it lets go of the keyboard again.

const fakeEditor = fakeCmEditor("");
vi.mock("../../../src/composables/usePubSub", () => ({
  usePubSub: () => ({ subscribe: () => () => {}, onReconnect: () => () => {} }),
}));
vi.mock("../../../src/components/cmEditor", async (orig) => {
  const actual = await orig<typeof import("../../../src/components/cmEditor")>();
  return { ...actual, createEditor: () => fakeEditor };
});

const ROWS = [
  { name: "README.md", dir: false, size: 10 },
  { name: "src", dir: true, size: 0 },
];

function mockFs() {
  globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes("/list")) return { ok: true, json: async () => ({ entries: ROWS }) };
    if (url.includes("/text")) return { ok: true, json: async () => ({ text: "# hello", version: "v1" }) };
    return { ok: true, json: async () => ({ ok: true, version: "v2" }) };
  }) as unknown as typeof fetch;
}

type PaneProps = { cwd?: string | null; insertTarget?: boolean; insertTargetCwd?: string | null; canvasTarget?: boolean; workspace?: string | null };

const mountPane = async (props: PaneProps = {}) => {
  const w = mount(FilesPane, {
    props: { cwd: "/proj", insertTarget: true, insertTargetCwd: "/proj", ...props },
    attachTo: document.body,
    global: { stubs: { FilesCanvasView: true } },
  });
  await flushPromises();
  return w;
};

const menu = () => document.body.querySelector('[data-testid="files-row-menu"]');
const item = (id: string) => document.body.querySelector<HTMLElement>(`[data-testid="files-row-action-${id}"]`);
// Each item leads with a Material Symbols ligature, which renders as its own text node — the
// same strip TerminalCell.spec.ts does for the path menu.
const itemLabel = (text: string) => text.replace(/^\S+\s+/, "");
const allLabels = () =>
  [...document.body.querySelectorAll('[data-testid="files-row-menu"] [role="menuitem"]')].map((b) => itemLabel(b.textContent?.trim() ?? ""));
// The tree's file operations (#2578) close every menu; the cases below are about what comes before
// them, and the last case pins that they are there.
const FILE_OP_LABELS = ["New file…", "New folder…", "Rename…", "Move to Trash"];
const labels = () => allLabels().filter((label) => !FILE_OP_LABELS.includes(label));

/** A real event, so `defaultPrevented` means what it means in a browser. */
const rightClick = (el: Element, clientX = 40, clientY = 60) => {
  const event = new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX, clientY });
  el.dispatchEvent(event);
  return event;
};

describe("the files tree's row menu", () => {
  beforeEach(mockFs);
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("offers both paths on a right-click, and inserts the one that is picked", async () => {
    const w = await mountPane();
    rightClick(w.findAll('[data-testid="files-row"]')[0].element);
    await flushPromises();

    expect(labels()).toEqual(["Open in a new tab", "Show in folder", "Download", "Insert relative path", "Insert absolute path"]);
    item("insert-relative")?.click();
    await flushPromises();
    expect(w.emitted("insert-text")).toEqual([["README.md "]]);
    expect(menu()).toBeNull(); // picking is done
  });

  it("inserts the absolute path from a directory row", async () => {
    const w = await mountPane();
    rightClick(w.findAll('[data-testid="files-row"]')[1].element);
    await flushPromises();
    item("insert-absolute")?.click();
    await flushPromises();
    expect(w.emitted("insert-text")).toEqual([["/proj/src "]]);
  });

  // #1923: the row is where "show me this file" starts. Since #3008 the Canvas is a view of the
  // pane's own, so the entry brings the file to the front and switches it to that view.
  it("opens a renderable file in the pane's Canvas view from the row, without opening it first", async () => {
    const w = await mountPane({ canvasTarget: true, workspace: "/ws" });
    rightClick(w.findAll('[data-testid="files-row"]')[0].element); // README.md
    await flushPromises();

    expect(labels()).toEqual(["Open in a new tab", "Open in the Canvas", "Show in folder", "Download", "Insert relative path", "Insert absolute path"]);
    item("open-canvas")?.click();
    await flushPromises();
    expect(w.findComponent({ name: "FilesCanvasView" }).props("card")).toMatchObject({ toolName: "presentDocument", data: { docPath: "/proj/README.md" } });
    expect(w.emitted("insert-text")).toBeUndefined();
    expect(menu()).toBeNull();
  });

  // A directory is not something a plugin renders, so the row keeps the two inserts it had. Its
  // file-manager entry words itself for a folder — "Show in folder" would promise its parent.
  it("does not offer the Canvas on a row nothing can render", async () => {
    const w = await mountPane({ canvasTarget: true, workspace: "/ws" });
    rightClick(w.findAll('[data-testid="files-row"]')[1].element); // src/
    await flushPromises();
    expect(labels()).toEqual(["Open as gallery", "Open this folder", "Insert relative path", "Insert absolute path"]);
  });

  // The full-screen view mounts the same pane with no terminal beside it, and until #2039 the
  // menu was empty there — so the right-click was left to the browser rather than swallowed for
  // nothing. Showing a row in the file manager needs no terminal, and is most useful exactly
  // there: it is how a produced file is handed to another app.
  it("still opens where there is no terminal, now that one entry needs none", async () => {
    const w = await mountPane({ insertTarget: false });
    const event = rightClick(w.findAll('[data-testid="files-row"]')[0].element);
    await flushPromises();

    expect(labels()).toEqual(["Open in a new tab", "Show in folder", "Download"]);
    expect(event.defaultPrevented).toBe(true);
  });

  it("drops the relative path when the terminal is in another directory", async () => {
    const w = await mountPane({ insertTargetCwd: "/other" });
    rightClick(w.findAll('[data-testid="files-row"]')[0].element);
    await flushPromises();

    expect(labels()).toEqual(["Open in a new tab", "Show in folder", "Download", "Insert absolute path"]);
  });

  it("opens from the keyboard, on both spellings of the menu key", async () => {
    const w = await mountPane();
    const row = w.findAll('[data-testid="files-row"]')[0];

    await row.trigger("keydown", { key: "F10", shiftKey: true });
    expect(menu()).not.toBeNull();
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    await flushPromises();
    expect(menu()).toBeNull();

    await row.trigger("keydown", { key: "ContextMenu" });
    expect(menu()).not.toBeNull();
  });

  // The whole point of the Shift+F10 entrance. Without the focus move the menu renders where a
  // keyboard user cannot reach it: the items are in a Teleport at the END of the document, a
  // page of tab stops from the tree they were opened in (Codex, PR #1912).
  it("is usable from the keyboard end to end: open, move, activate", async () => {
    const w = await mountPane();
    const row = w.findAll('[data-testid="files-row"]')[0];
    await row.trigger("keydown", { key: "F10", shiftKey: true });
    await flushPromises();
    // The first item, which on a file row is opening it in a new tab (#2267).
    expect(document.activeElement).toBe(item("open-tab"));

    const down = (): void => void menu()?.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
    down();
    expect(document.activeElement).toBe(item("reveal"));
    down();
    expect(document.activeElement).toBe(item("download"));
    down();
    expect(document.activeElement).toBe(item("insert-relative"));
    down();
    expect(document.activeElement).toBe(item("insert-absolute"));
    down();
    expect(document.activeElement).toBe(item("new-file")); // the tree's own operations follow (#2578)
    menu()?.dispatchEvent(new KeyboardEvent("keydown", { key: "End", bubbles: true }));
    expect(allLabels().at(-1)).toBe(document.activeElement?.textContent?.trim().replace(/^\S+\s/, ""));
    down();
    expect(document.activeElement).toBe(item("open-tab")); // wraps

    down();
    down();
    down();
    expect(document.activeElement).toBe(item("insert-relative"));

    (document.activeElement as HTMLElement).click(); // what Enter does on a button
    await flushPromises();
    expect(w.emitted("insert-text")).toEqual([["README.md "]]);
  });

  // Focus left on a removed menu item drops the keyboard to the top of the document — the same
  // rule the cell's path menu and the launch panel already follow.
  it("gives the keyboard back to the row when the menu is dismissed", async () => {
    const w = await mountPane();
    const row = w.findAll('[data-testid="files-row"]')[0].element as HTMLElement;
    row.focus();
    rightClick(row);
    await flushPromises();

    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    await flushPromises();
    expect(document.activeElement).toBe(row);
  });

  // But NOT after an insert. `insertText` ends in `term.focus()`, so the terminal is where the
  // user is about to type the sentence the path belongs to — taking the keyboard back to the
  // tree would be the pane undoing the thing it was just asked to do.
  it("does not take the keyboard back after inserting", async () => {
    const w = await mountPane();
    const row = w.findAll('[data-testid="files-row"]')[0].element as HTMLElement;
    row.focus();
    rightClick(row);
    await flushPromises();

    item("insert-relative")?.click();
    await flushPromises();
    expect(document.activeElement).not.toBe(row);
  });

  // ...but NOT when the user has already said where focus belongs by clicking somewhere else.
  it("closes on a click outside without taking focus back", async () => {
    const w = await mountPane();
    const row = w.findAll('[data-testid="files-row"]')[0].element as HTMLElement;
    rightClick(row);
    await flushPromises();

    window.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true }));
    await flushPromises();
    expect(menu()).toBeNull();
    expect(document.activeElement).not.toBe(row);
  });

  // A left-click still opens the file: the menu is an addition to the row, not a replacement.
  it("leaves the row's own click alone", async () => {
    const w = await mountPane();
    await w.findAll('[data-testid="files-row"]')[0].trigger("click");
    await flushPromises();
    expect(fakeEditor.setDoc).toHaveBeenCalledWith("# hello", "README.md");
  });

  // #2694. The tree's empty space is the root: its menu offers a new file or folder there, and only that.
  it("opens a root menu on the tree's empty space", async () => {
    const w = await mountPane();
    const event = rightClick(w.get("nav").element);
    await flushPromises();
    expect(event.defaultPrevented).toBe(true);
    expect(allLabels()).toEqual(["New file…", "New folder…"]);
  });

  // The keyboard reaches it too, and gets the empty space back when the menu is dismissed.
  it("opens the root menu from the keyboard, and gives the keyboard back", async () => {
    const w = await mountPane();
    const nav = w.get("nav").element;
    if (!(nav instanceof HTMLElement)) throw new Error("no tree");
    nav.focus();
    nav.dispatchEvent(new KeyboardEvent("keydown", { key: "F10", shiftKey: true, bubbles: true }));
    await flushPromises();
    expect(allLabels()).toEqual(["New file…", "New folder…"]);
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    await flushPromises();
    expect(document.activeElement).toBe(nav);
  });

  // Nothing new goes on a root that could not be listed.
  it("offers no root menu while the tree could not be read", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ error: "unreadable" }), { status: 500 })),
    );
    const w = await mountPane();
    rightClick(w.get("nav").element);
    await flushPromises();
    expect(menu()).toBeNull();
    vi.unstubAllGlobals();
  });

  // An empty folder has no row to right-click, so what the menu would offer is right there.
  it("offers a new file or folder in an empty folder, from the keyboard too", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => new Response(JSON.stringify(String(input).includes("/list") ? { entries: [] } : { ok: true }))),
    );
    const prompt = vi.spyOn(window, "prompt").mockReturnValue(null);
    const w = await mountPane();
    const button = w.get('[data-testid="files-empty-new-file"]');
    expect(button.text()).toBe("New file…");
    await button.trigger("click");
    await flushPromises();
    expect(prompt).toHaveBeenCalledWith("Name of the new file", "");
    prompt.mockRestore();
    vi.unstubAllGlobals();
  });
});
