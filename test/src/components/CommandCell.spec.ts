import { describe, it, expect, vi, afterEach } from "vitest";
import { mount, flushPromises } from "@vue/test-utils";
import { nextTick } from "vue";
import CommandCell from "../../../src/components/CommandCell.vue";
import type { RunCommand } from "../../../src/components/runCommand.js";
import { cellSlotKey } from "../../../src/components/cellSlotKey";
import { connView } from "../../../src/composables/useTerminalConnections";
import { initialConnView } from "../../../src/composables/connViewFrames";

// Stub the terminal so no xterm/WebSocket is needed; it forwards the props the cell
// passes (command/connectKey), can emit "exit" to drive the re-run UI, and exposes
// readOutput() so the summarize action has captured output to send.
const CAPTURED_OUTPUT = "npm ERR! cannot find module foo";
const hint = vi.hoisted(() => vi.fn());
vi.mock("../../../src/components/Terminal.vue", () => ({
  default: {
    name: "TerminalView",
    props: ["sessionId", "persistKey", "connectKey", "cwd", "command", "pathMenuPicker"],
    emits: ["exit"],
    template: '<div class="stub-term" />',
    methods: {
      readOutput() {
        return CAPTURED_OUTPUT;
      },
      showHint: hint,
    },
  },
}));

const COMMAND: RunCommand = { source: "script", index: 2, label: "Dev server", cwd: "/work/proj" };
const CELL_ID = "c0ffee00-0000-4000-8000-000000000001";
const SLOT = cellSlotKey(CELL_ID);
const mountCell = () => mount(CommandCell, { props: { expanded: false, cellId: CELL_ID, command: COMMAND, home: "/work" } });
// What the connection manager records when the command ends, or forgets when it runs again.
const slotSays = (commandExited: boolean) => connView.set(SLOT, { ...initialConnView(null), commandExited });
const term = (w: ReturnType<typeof mount>) => w.findComponent({ name: "TerminalView" });
const jsonResponse = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

describe("CommandCell", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    connView.delete(SLOT);
  });

  // #965: the whole cell — header included — sits in one wrapper, so the focus zoom can be
  // cancelled about the cell's own centre. A second element child, or content left outside the
  // wrapper, would scale with the frame and resample the terminal's canvas.
  it("keeps its whole content in the focus-zoom wrapper", () => {
    const root = mountCell().element;
    expect(root.children).toHaveLength(1);
    expect(root.children[0].className).toContain("group-[.focused]/cell:scale-[calc(1/var(--focus-zoom))]");
  });

  it("shows the label + dir and runs the command in its directory", () => {
    const w = mountCell();
    expect(w.find(".cell-cmd").text()).toContain("Dev server");
    expect(w.find(".cell-dir-path").text()).toBe("~/proj"); // ~-anchored to home
    expect(term(w).props("command")).toEqual(COMMAND);
    expect(term(w).props("cwd")).toBe("/work/proj"); // runs in the cell's dir
    expect(term(w).props("sessionId")).toBeNull(); // not a Claude session
  });

  // The path menu is on every cell (#2364). A command's output terminal has no slot anything outside
  // can type into, so Insert a file path is the one item it does not offer.
  it("offers the path menu without Insert a file path, and Browse files asks the grid", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse({ githubUrl: null })),
    );
    const w = mountCell();
    await flushPromises();
    await w.find('[data-testid="cell-dir"]').trigger("click");
    const labels = w.findAll('[data-testid="cell-path-item"]').map((b) => b.text().replace(/^[a-z_]+\s+/, ""));
    expect(labels).toEqual(["Reveal in the file manager", "Browse files in the app", "New terminal here"]);
    await w.findAll('[data-testid="cell-path-item"]')[1].trigger("click");
    expect(w.emitted("open-files")).toHaveLength(1);
  });

  it("shows a failed reveal on its terminal's banner", async () => {
    hint.mockClear();
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) =>
        String(url).includes("/api/open-dir") ? jsonResponse({ error: "no file manager" }, 500) : jsonResponse({ githubUrl: null }),
      ),
    );
    const w = mountCell();
    await flushPromises();
    await w.find('[data-testid="cell-dir"]').trigger("click");
    await w.findAll('[data-testid="cell-path-item"]')[0].trigger("click");
    await flushPromises();
    expect(hint).toHaveBeenCalledWith("no file manager", "folder_open");
  });

  // It has no path menu, so a failed drop must not point at one.
  it("does not tell the terminal it has a path-menu picker", () => {
    expect(term(mountCell()).props("pathMenuPicker")).toBeUndefined();
  });

  it("files its terminal under the cell's own slot, so a page turn does not end the command", () => {
    expect(term(mountCell()).props("persistKey")).toBe(SLOT);
  });

  it("offers a re-run only once the slot says the command ended, and re-running reconnects", async () => {
    slotSays(false);
    const w = mountCell();
    expect(w.find('[aria-label="Re-run command"]').exists()).toBe(false);

    slotSays(true);
    await nextTick();
    const rerun = w.find('[aria-label="Re-run command"]');
    expect(rerun.exists()).toBe(true);

    const before = term(w).props("connectKey");
    await rerun.trigger("click");
    expect(term(w).props("connectKey")).toBe(before + 1); // forces a fresh connect
  });

  it("offers the re-run at once when it mounts on a slot whose command ended while it was away", () => {
    slotSays(true);
    expect(mountCell().find('[aria-label="Re-run command"]').exists()).toBe(true);
  });

  it("emits toggle-expand and close from the header buttons", async () => {
    const w = mountCell();
    await w.find('[aria-label="Expand terminal"]').trigger("click");
    await w.find('[aria-label="Close terminal"]').trigger("click");
    expect(w.emitted("toggle-expand")).toHaveLength(1);
    expect(w.emitted("close")).toHaveLength(1);
  });

  // All five chrome events now reach the parent through ONE object binding (cellChromeBinding)
  // rather than five hand-written `@` lines. A key that binding gets wrong is a button that
  // silently does nothing, and canvas/tools had no cell-level coverage at all — so all five are
  // asserted, not just the two that already were.
  it("forwards every chrome event, including the canvas, tools and collections toggles", async () => {
    const w = mount(CommandCell, {
      props: { expanded: true, canvasAvailable: true, collectionsAvailable: true, cellId: CELL_ID, command: COMMAND, home: "/work" },
      attachTo: document.body,
    });
    // The pane toggles are items in the header's tools menu (teleported to <body>).
    const pickTool = async (id: string) => {
      await w.find('[data-testid="cell-tools-btn"]').trigger("click");
      document.body.querySelector<HTMLButtonElement>(`[data-testid="cell-pane-menu-${id}"]`)?.click();
      await nextTick();
    };
    await pickTool("canvas");
    await pickTool("tools");
    await pickTool("collections");
    await w.find('[aria-label="Restore terminal"]').trigger("click");
    await w.find('[aria-label="Close terminal"]').trigger("click");
    expect(w.emitted("toggle-canvas")).toHaveLength(1);
    expect(w.emitted("toggle-tools")).toHaveLength(1);
    // The one this list was missing while the button was dead — see cellChromeForwarding.spec.
    expect(w.emitted("toggle-collections")).toHaveLength(1);
    expect(w.emitted("toggle-expand")).toHaveLength(1);
    expect(w.emitted("close")).toHaveLength(1);
    w.unmount();
  });

  // Canvas is disabled when the directory has no render MCP, so the binding must carry
  // canvasAvailable through — a `true` that arrived as undefined would disable a usable entry.
  it("disables the canvas entry when the cell has no render MCP", async () => {
    const canvasDisabled = async (props: Record<string, unknown>) => {
      const w = mount(CommandCell, { props: { expanded: true, cellId: CELL_ID, command: COMMAND, home: "/work", ...props }, attachTo: document.body });
      await w.find('[data-testid="cell-tools-btn"]').trigger("click");
      const disabled = document.body.querySelector<HTMLButtonElement>('[data-testid="cell-pane-menu-canvas"]')?.disabled;
      w.unmount();
      return disabled;
    };
    expect(await canvasDisabled({})).toBe(true);
    expect(await canvasDisabled({ canvasAvailable: true })).toBe(false);
  });

  it("zooms on a header-background click in the normal grid (mirrors clicking the body)", async () => {
    const w = mountCell(); // expanded: false, zoomed: undefined → tiled grid
    expect(w.find(".cell-header").classes()).toContain("is-zoomable");
    await w.find(".cell-header").trigger("click");
    expect(w.emitted("toggle-expand")).toHaveLength(1);
  });

  it("zooms on a header-background click when it's a filmstrip thumbnail", async () => {
    const w = mount(CommandCell, { props: { expanded: false, zoomed: true, cellId: CELL_ID, command: COMMAND, home: "/work" } });
    expect(w.find(".cell-header").classes()).toContain("is-zoomable");
    await w.find(".cell-header").trigger("click");
    expect(w.emitted("toggle-expand")).toHaveLength(1);
  });

  it("does not zoom on a header-background click while expanded (restore via the ⤡ button)", async () => {
    const w = mount(CommandCell, { props: { expanded: true, cellId: CELL_ID, command: COMMAND, home: "/work" } });
    expect(w.find(".cell-header").classes()).not.toContain("is-zoomable");
    await w.find(".cell-header").trigger("click");
    expect(w.emitted("toggle-expand")).toBeUndefined();
  });
});

describe("CommandCell summarize", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("has no summary panel until the button is clicked", () => {
    const w = mountCell();
    expect(w.find('[aria-label="Summarize command output"]').exists()).toBe(true);
    expect(w.find('[data-testid="cell-summary"]').exists()).toBe(false);
  });

  it("posts the captured output and renders the returned summary", async () => {
    const fetchMock = vi.fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>(() =>
      Promise.resolve(jsonResponse({ summary: "Errors: missing module foo\nSuggested fix: yarn add foo", truncated: false })),
    );
    vi.stubGlobal("fetch", fetchMock);

    const w = mountCell();
    await w.find('[aria-label="Summarize command output"]').trigger("click");
    await flushPromises();

    // The path menu also asks /api/git-remote on mount; only the summarize call is this test's.
    const summarizeCalls = fetchMock.mock.calls.filter(([url]) => url === "/api/command/summarize");
    expect(summarizeCalls).toHaveLength(1);
    const [, init] = summarizeCalls[0];
    const sent = JSON.parse(String(init?.body));
    expect(sent.log).toContain("npm ERR!");
    expect(typeof sent.locale).toBe("string"); // browser locale forwarded for the reply language
    expect(w.find('[data-testid="cell-summary-text"]').text()).toContain("missing module foo");
  });

  it("copies the command + summary as a prompt to the clipboard", async () => {
    const writeText = vi.fn<(text: string) => Promise<void>>(() => Promise.resolve());
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse({ summary: "Errors: missing module foo", truncated: false })),
    );
    const w = mountCell();
    await w.find('[aria-label="Summarize command output"]').trigger("click");
    await flushPromises();

    await w.find('[data-testid="cell-summary-continue"]').trigger("click");
    expect(writeText).toHaveBeenCalledOnce();
    const copied = String(writeText.mock.calls[0][0]);
    expect(copied).toContain("Dev server"); // the command label
    expect(copied).toContain("/work/proj"); // the command's dir
    expect(copied).toContain("missing module foo"); // the summary
    await flushPromises();
    expect(w.find('[data-testid="cell-summary-continue"]').text()).toContain("Copied");
  });

  it("does not throw when the clipboard API is unavailable (insecure origin / webview)", async () => {
    vi.stubGlobal("navigator", {}); // no `clipboard`
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse({ summary: "Errors: boom", truncated: false })),
    );
    const w = mountCell();
    await w.find('[aria-label="Summarize command output"]').trigger("click");
    await flushPromises();
    await w.find('[data-testid="cell-summary-continue"]').trigger("click"); // must not throw
    expect(w.find('[data-testid="cell-summary-continue"]').text()).toContain("Copy"); // stays "Copy as prompt"
  });

  it("shows the truncation note when the server truncated the log", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse({ summary: "Errors: boom", truncated: true })),
    );
    const w = mountCell();
    await w.find('[aria-label="Summarize command output"]').trigger("click");
    await flushPromises();
    expect(w.find('[data-testid="cell-summary-note"]').exists()).toBe(true);
  });

  it("surfaces the server error message on failure", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse({ error: "summary failed: not logged in" }, 502)),
    );
    const w = mountCell();
    await w.find('[aria-label="Summarize command output"]').trigger("click");
    await flushPromises();
    expect(w.find('[data-testid="cell-summary-error"]').text()).toContain("not logged in");
    expect(w.find('[data-testid="cell-summary-text"]').exists()).toBe(false);
  });

  it("dismisses the summary panel", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse({ summary: "ok", truncated: false })),
    );
    const w = mountCell();
    await w.find('[aria-label="Summarize command output"]').trigger("click");
    await flushPromises();
    expect(w.find('[data-testid="cell-summary"]').exists()).toBe(true);
    await w.find('[aria-label="Dismiss summary"]').trigger("click");
    expect(w.find('[data-testid="cell-summary"]').exists()).toBe(false);
  });

  // #2007, the other half: the command cell reaches the shared chrome the same way the launcher
  // does and binds no `toggle-park` either, so the button was equally dead here.
  it("offers no park button: an ephemeral run has nothing to come back to", () => {
    expect(mountCell().find('[data-testid="cell-park-btn"]').exists()).toBe(false);
  });
});
