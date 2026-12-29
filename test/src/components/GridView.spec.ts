import { isRecord } from "../../../common/isRecord";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { cellSlotKey } from "../../../src/components/cellSlotKey";
import { mount, flushPromises, type VueWrapper } from "@vue/test-utils";
import { router } from "../../../src/router";
import { PANE_COMMAND_CHANNEL } from "../../../common/paneCommand";
import { gridDeepLinkMissed } from "../../../src/composables/useGridDeepLink";
import { holdClock } from "../../support/heldClock";
import { defineComponent, h, KeepAlive, type Component } from "vue";

// App.vue renders GridView inside <KeepAlive>, and the grid registers its openers (new terminal,
// spawned-chat placement) on ACTIVATE so a cached-but-hidden grid is never mutated behind the
// user's back. onActivated does not fire for a bare mount, so a test that skips the KeepAlive
// silently exercises a grid that registered nothing — which is not the component the app runs.
const mountActivated = (component: Component, options: Parameters<typeof mount>[1]) => mount({ render: () => h(KeepAlive, null, [h(component)]) }, options);

// The grid subscribes to the pub/sub socket on mount — stub it so no real socket opens. The
// handlers are kept so a test can push on a channel the way the server would.
const pubsub = vi.hoisted(() => {
  const handlers = new Map<string, Set<(data: unknown) => void>>();
  const reconnects = new Set<() => void>();
  return {
    handlers,
    reconnects,
    push(channel: string, data: unknown) {
      handlers.get(channel)?.forEach((cb) => cb(data));
    },
    reconnect() {
      reconnects.forEach((cb) => cb());
    },
    reset() {
      handlers.clear();
      reconnects.clear();
    },
  };
});
vi.mock("../../../src/composables/usePubSub", () => ({
  usePubSub: () => ({
    subscribe: (channel: string, cb: (data: unknown) => void) => {
      const set = pubsub.handlers.get(channel) ?? new Set();
      set.add(cb);
      pubsub.handlers.set(channel, set);
      return () => set.delete(cb);
    },
    onReconnect: () => () => {},
    onConnect: (cb: () => void) => {
      pubsub.reconnects.add(cb);
      return () => pubsub.reconnects.delete(cb);
    },
  }),
}));

// Session ids for the roster-ordering test (must be valid UUIDs or parseGridState drops them).
const IDS = vi.hoisted(() => ({
  blocked: "11111111-1111-1111-1111-111111111111",
  idleA: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
  idleB: "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb",
}));
// Feed one blocked session so the auto sort has something to float to the front.
vi.mock("../../../src/composables/useGridActivity", () => ({
  useGridActivity: () => ({ activity: new Map([[IDS.blocked, { working: false, waiting: true, event: "Notification" }]]) }),
}));

type FetchUrl = string | URL | Request; // what a fetch stub's first argument can be

// Config GET hydrates pushEnabled=true; capture POSTs so we can assert the toggle saves.
// The grid is mounted here without the router plugin, and several of its behaviours now ask the
// singleton where the user actually IS — shortcuts and the unplaced sweep only apply while
// /terminals is on screen, since the grid stays mounted underneath an overlay (#1193).
beforeEach(async () => {
  await router.push("/terminals");
  await flushPromises();
});

const posts: Array<{ url: string; body: unknown }> = [];
beforeEach(() => {
  posts.length = 0;
  pubsub.reset();
  localStorage.clear();
  globalThis.fetch = vi.fn(async (url: FetchUrl, init?: RequestInit) => {
    const u = String(url);
    if (u.includes("/api/config")) {
      if (init?.method === "POST") posts.push({ url: u, body: init.body });
      return {
        ok: true,
        json: async () => ({
          cwd: "/w",
          home: "/w",
          cwdPresets: [],
          soundFile: null,
          pushEnabled: true,
          prRepos: [],
          launchers: [],
          userMcpServers: [],
          buttons: null,
          chips: null,
        }),
      } as Response;
    }
    return { ok: true, json: async () => ({}) } as Response;
  }) as typeof fetch;
});

// A SettingsModal stub whose props we can inspect + whose emits we can drive.
const SettingsStub = {
  name: "SettingsModal",
  props: ["soundFile", "pushEnabled", "prRepos", "launchers", "userMcpServers", "cwd", "sessionId"],
  emits: ["update-push-enabled", "close"],
  template: '<div class="settings-stub" />',
};
// A toolbar stub that lets us open the settings modal (GridView: @settings="showSettings = true").
const ToolbarStub = { name: "AppToolbar", emits: ["settings"], template: '<button class="open-settings" @click="$emit(\'settings\')" />' };

// At module scope, not inside a test. Measured on this file: the import was 2132ms while the
// mount it feeds was 18ms — so the first test to run was billed two seconds of module loading
// against `testTimeout`, and on a loaded runner that is what crossed 15s (#1314). Collection
// has no per-test budget, so the same work costs nothing here.
const GridView = (await import("../../../src/components/GridView.vue")).default;

const mountGrid = async () => {
  const w = mount(GridView, {
    global: { stubs: { TerminalGrid: true, AppToolbar: ToolbarStub, SettingsModal: SettingsStub } },
  });
  await flushPromises(); // onMounted loadConfig
  return w;
};

// A TerminalGrid stub that exposes the ordering props the roster/grid receive.
const OrderStub = {
  name: "TerminalGrid",
  props: ["cells", "listRows", "expandedUid", "reorderable"],
  template: '<div class="order-stub" />',
};

describe("GridView roster ordering (#720)", () => {
  it("orders the cockpit roster (listRows) attention-first in auto mode, matching the grid", async () => {
    // Auto sort, one cell zoomed (roster visible); the middle cell (uid→1) is the blocked one.
    localStorage.setItem(
      "grid_v2",
      JSON.stringify({
        cells: [
          { uid: 10, session: IDS.idleA, cwd: "/w" },
          { uid: 11, session: IDS.blocked, cwd: "/w" },
          { uid: 12, session: IDS.idleB, cwd: "/w" },
        ],
        expanded: 10,
        page: 0,
        sortMode: "auto",
      }),
    );
    const w = mount(GridView, {
      global: { stubs: { TerminalGrid: OrderStub, AppToolbar: ToolbarStub, SettingsModal: SettingsStub } },
    });
    await flushPromises();
    const grid = w.findComponent(OrderStub);
    // The blocked cell (renumbered uid 1) floats to the top; the two idle cells keep manual order.
    const rosterOrder = grid.props("listRows").map((r: { uid: number }) => r.uid);
    expect(rosterOrder).toEqual([1, 0, 2]);
    // The grid reads the SAME ordering — roster and grid can't drift.
    expect(grid.props("cells").map((c: { uid: number }) => c.uid)).toEqual([1, 0, 2]);
    // And so does a link (#4123): "this machine's first cell" is the first in that order.
    await router.push("/terminals?host=");
    await flushPromises();
    expect(grid.props("expandedUid")).toBe(1);
    w.unmount();
  });

  // The last untested link in the parking chain (#992): the cell's persisted flag has to reach the
  // roster ROW that renders it. rosterAlertClass and the row's binding are each pinned elsewhere,
  // so a mapping stuck at `false` here would leave every one of those green while no roster row
  // ever sank. Driven from localStorage, the way a reloaded grid actually gets the flag.
  it("carries each cell's parked flag onto its roster row", async () => {
    localStorage.setItem(
      "grid_v2",
      JSON.stringify({
        cells: [
          { uid: 20, session: IDS.idleA, cwd: "/w" },
          { uid: 21, session: IDS.idleB, cwd: "/w", parked: true },
        ],
        expanded: 20,
        page: 0,
        sortMode: "manual",
      }),
    );
    const w = mount(GridView, {
      global: { stubs: { TerminalGrid: OrderStub, AppToolbar: ToolbarStub, SettingsModal: SettingsStub } },
    });
    await flushPromises();
    const rows = w.findComponent(OrderStub).props("listRows");
    expect(rows.map((r: { parked: boolean }) => r.parked)).toEqual([false, true]);
    w.unmount();
  });

  // `Cell.agent` is absent for Claude AND for a cell that is no agent session at all, so reading
  // it as "claude" (which the row did) put Anthropic's mark on every launcher chip and shell
  // terminal in the roster. The row has to answer "shell" for those and only then fall back.
  it("says shell for a launcher row and keeps the agent for a session row", async () => {
    localStorage.setItem(
      "grid_v2",
      JSON.stringify({
        cells: [
          { uid: 30, session: IDS.idleA, cwd: "/w" },
          { uid: 31, session: IDS.idleB, cwd: "/w", agent: "codex" },
          { uid: 32, session: IDS.blocked, cwd: "/w", launcher: { shell: true, label: "shell" } },
        ],
        expanded: 30,
        page: 0,
        sortMode: "manual",
      }),
    );
    const w = mount(GridView, {
      global: { stubs: { TerminalGrid: OrderStub, AppToolbar: ToolbarStub, SettingsModal: SettingsStub } },
    });
    await flushPromises();
    const rows = w.findComponent(OrderStub).props("listRows");
    expect(rows.map((r: { agent: string | null }) => r.agent)).toEqual(["claude", "codex", "shell"]);
    w.unmount();
  });
});

// A toolbar stub that surfaces the view-toggle props and can fire the toggle-view event, plus a
// TerminalGrid stub exposing the listMode prop — together they trace the header → GridView → grid
// wiring for the roster ⇄ strip toggle.
const ViewToggleToolbarStub = {
  name: "AppToolbar",
  props: ["showViewToggle", "listMode"],
  emits: ["toggle-view"],
  template: '<button class="toggle-view" @click="$emit(\'toggle-view\')" />',
};
const ListModeGridStub = { name: "TerminalGrid", props: ["listMode", "expandedUid"], template: '<div class="lm-stub" />' };

describe("GridView view toggle wiring", () => {
  it("shows the toggle only while zoomed and flips the grid's listMode when the header fires toggle-view", async () => {
    localStorage.setItem("grid_v2", JSON.stringify({ cells: [{ uid: 10, session: IDS.idleA, cwd: "/w" }], expanded: 10, page: 0, sortMode: "manual" }));
    const w = mount(GridView, {
      global: { stubs: { TerminalGrid: ListModeGridStub, AppToolbar: ViewToggleToolbarStub, SettingsModal: SettingsStub } },
    });
    await flushPromises();
    const toolbar = w.findComponent(ViewToggleToolbarStub);
    const grid = w.findComponent(ListModeGridStub);
    // A cell is expanded → the toggle is offered, and both surfaces start in roster (list) mode.
    expect(toolbar.props("showViewToggle")).toBe(true);
    expect(toolbar.props("listMode")).toBe(true);
    expect(grid.props("listMode")).toBe(true);
    // The header toggle flips roster → strip for the grid too.
    await toolbar.trigger("click");
    expect(grid.props("listMode")).toBe(false);
    expect(toolbar.props("listMode")).toBe(false);
    w.unmount();
  });

  it("hides the toggle when nothing is expanded", async () => {
    localStorage.setItem("grid_v2", JSON.stringify({ cells: [{ uid: 10, session: IDS.idleA, cwd: "/w" }], expanded: null, page: 0, sortMode: "manual" }));
    const w = mount(GridView, {
      global: { stubs: { TerminalGrid: ListModeGridStub, AppToolbar: ViewToggleToolbarStub, SettingsModal: SettingsStub } },
    });
    await flushPromises();
    expect(w.findComponent(ViewToggleToolbarStub).props("showViewToggle")).toBe(false);
    w.unmount();
  });
});

describe("GridView sort-reorder focus wiring (#4072)", () => {
  it("hands the rule its cells on screen and the zoom and view mode the user sets", async () => {
    sortReorderFocus.args.length = 0;
    localStorage.setItem("grid_v2", JSON.stringify({ cells: [{ uid: 10, session: IDS.idleA, cwd: "/w" }], expanded: 10, page: 0, sortMode: "manual" }));
    const w = mount(GridView, {
      global: { stubs: { TerminalGrid: ListModeGridStub, AppToolbar: ViewToggleToolbarStub, SettingsModal: SettingsStub } },
    });
    await flushPromises();
    expect(sortReorderFocus.args).toHaveLength(1);
    const [state, displayCells, , zoomedUid, listMode] = sortReorderFocus.args[0];
    // Loading renumbers uids, so the zoomed cell is read back from the state handed over.
    const [only] = state.value.cells;
    expect(displayCells.value.map((c) => c.id)).toEqual([only.id]);
    expect(zoomedUid.value).toBe(only.uid);
    expect(listMode.value).toBe(true);
    // A page a followed link turns is the sort's (#4123): the guard is asked the link's own question.
    expect(sortReorderFocus.args[0][5]).toBe(linkPageTurns.at(-1));
    await w.findComponent(ViewToggleToolbarStub).trigger("click");
    expect(listMode.value).toBe(false);
    w.unmount();
  });

  // The guard must see a sort's entrants before a close notice's drop on show rewrites the stored ids
  // (cellCloseNoticeSortFocus.spec.ts runs the two in this order).
  it("registers the sort guard before the close notice", async () => {
    watcherOrder.length = 0;
    const w = mount(GridView, { global: { stubs: { TerminalGrid: OrderStub, AppToolbar: ToolbarStub, SettingsModal: SettingsStub } } });
    await flushPromises();
    expect(watcherOrder).toEqual(["sortFocus", "closeNotice"]);
    w.unmount();
  });
});

describe("GridView guide help (empty state)", () => {
  it("shows the guide footer (ja/en links) when no terminal is running, and hides it once one is", async () => {
    // Empty grid: ensureEntry leaves only the entry launch cell, so runningCount === 0.
    const empty = await mountGrid();
    const footer = empty.find("footer");
    expect(footer.exists()).toBe(true);
    const hrefs = footer.findAll("a").map((a) => a.attributes("href"));
    expect(hrefs).toContain("https://receptron.github.io/mulmoterminal/guide/ja/");
    expect(hrefs).toContain("https://receptron.github.io/mulmoterminal/guide/en/");
    empty.unmount();

    // A running session cell (occupied) — the newcomer hint must step out of the way.
    localStorage.setItem("grid_v2", JSON.stringify({ cells: [{ uid: 1, session: IDS.idleA, cwd: "/w" }], expanded: null, page: 0, sortMode: "manual" }));
    const running = mount(GridView, {
      global: { stubs: { TerminalGrid: true, AppToolbar: ToolbarStub, SettingsModal: SettingsStub } },
    });
    await flushPromises();
    expect(running.find("footer").exists()).toBe(false);
    running.unmount();
  });
});

describe("GridView settings wiring", () => {
  it("passes pushEnabled to SettingsModal and saves it on update-push-enabled (regression #347)", async () => {
    const w = await mountGrid();
    await w.find(".open-settings").trigger("click"); // open the settings modal
    const modal = w.findComponent(SettingsStub);
    expect(modal.exists()).toBe(true);
    // The grid view must reflect the saved config, not a default false.
    expect(modal.props("pushEnabled")).toBe(true);

    // Toggling in the grid view must persist via POST /api/config.
    modal.vm.$emit("update-push-enabled", false);
    await flushPromises();
    const pushPost = posts.find((p) => String(p.body).includes("pushEnabled"));
    expect(pushPost, "toggling push should POST /api/config").toBeTruthy();
    expect(String(pushPost?.body)).toContain('"pushEnabled":false');
  });
});

// #3414: a saved directory that is out of reach (an unplugged drive) is hidden from the launch
// surfaces but stays listed in Settings, the one place it can still be seen.
describe("GridView out-of-reach saved directories", () => {
  const KEPT = { label: "kept", path: "/w/kept" };
  const USB = { label: "usb", path: "/Volumes/USB/p" };
  const DirSettingsStub = { name: "SettingsModal", props: ["dirPaths"], template: '<div class="settings-stub" />' };

  it("lists the out-of-reach directory in Settings but not in the launch panel", async () => {
    globalThis.fetch = vi.fn(async (url: FetchUrl) => {
      const u = String(url);
      if (u === "/api/config/cwd-presets/prune-missing")
        return { ok: true, json: async () => ({ cwdPresets: [KEPT, USB], unreachable: [USB.path] }) } as Response;
      if (u.includes("/api/config")) return { ok: true, json: async () => ({ cwd: "/w", home: "/w", cwdPresets: [KEPT, USB] }) } as Response;
      return { ok: true, json: async () => ({}) } as Response;
    }) as typeof fetch;
    const w = mount(GridView, { global: { stubs: { TerminalGrid: true, AppToolbar: ToolbarStub, SettingsModal: DirSettingsStub } } });
    await flushPromises();

    expect(w.findComponent({ name: "TerminalGrid" }).props("presets")).toEqual([KEPT]);
    await w.find(".open-settings").trigger("click");
    expect(w.findComponent(DirSettingsStub).props("dirPaths")).toEqual([KEPT.path, USB.path]);
    w.unmount();
  });
});

// --- Keyboard shortcut wiring (#829) -------------------------------------------------
//
// The pure transforms are covered in gridTabs.spec.ts. What is covered HERE is the wiring
// GridView owns, which is where every bug in this feature actually lived: which ordered list
// the shortcuts are given, which cell the cursor is moved to, and whether a key that should
// only move ends up changing the layout.

// Focus calls land here instead of a real xterm; slot liveness/terminate are faked so the close
// path's cleanup (#1533) can be asserted without real sockets.
const focused = vi.hoisted(() => [] as string[]);
// What GridView hands the sort-reorder focus rule (#4072), so a call dropped or fed the wrong view is red.
type SortReorderFocusArgs = Parameters<typeof import("../../../src/composables/useSortReorderFocus").useSortReorderFocus>;
const sortReorderFocus = vi.hoisted((): { args: SortReorderFocusArgs[] } => ({ args: [] }));
// Which of the two pre-flush watchers GridView registers first (#4086 review).
const watcherOrder = vi.hoisted(() => [] as string[]);
vi.mock("../../../src/composables/useCellCloseNotice", async (orig) => {
  const real = await orig<typeof import("../../../src/composables/useCellCloseNotice")>();
  return {
    ...real,
    useCellCloseNotice: (...args: Parameters<typeof real.useCellCloseNotice>) => {
      watcherOrder.push("closeNotice");
      return real.useCellCloseNotice(...args);
    },
  };
});
vi.mock("../../../src/composables/useSortReorderFocus", async (orig) => {
  const real = await orig<typeof import("../../../src/composables/useSortReorderFocus")>();
  return {
    ...real,
    useSortReorderFocus: (...args: Parameters<typeof real.useSortReorderFocus>) => {
      watcherOrder.push("sortFocus");
      sortReorderFocus.args.push(args);
      return real.useSortReorderFocus(...args);
    },
  };
});

// What the link hands back for the sort guard (#4123), so GridView passing something else is red.
const linkPageTurns = vi.hoisted(() => [] as Array<() => boolean>);
vi.mock("../../../src/composables/useGridDeepLink", async (orig) => {
  const real = await orig<typeof import("../../../src/composables/useGridDeepLink")>();
  return {
    ...real,
    useGridDeepLink: (...args: Parameters<typeof real.useGridDeepLink>) => {
      const link = real.useGridDeepLink(...args);
      linkPageTurns.push(link.pageTurnedByLink);
      return link;
    },
  };
});

const slots = vi.hoisted(() => ({ live: new Set<string>(), holding: new Set<string>(), terminated: [] as string[], released: [] as string[] }));
const focusSuppressed = vi.hoisted(() => [] as number[]);
vi.mock("../../../src/composables/sortEntrantFocus", async (orig) => {
  const actual = await orig<typeof import("../../../src/composables/sortEntrantFocus")>();
  return {
    ...actual,
    suppressAttachFocusUntilSettled: (uids: Iterable<number>) => {
      focusSuppressed.push(...uids);
      actual.suppressAttachFocusUntilSettled(uids);
    },
  };
});
const attentionSent = vi.hoisted(() => [] as Array<{ key: string; waiting: boolean }>);
vi.mock("../../../src/composables/useTerminalConnections", async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  focus: (key: string) => focused.push(key),
  slotLive: (key: string) => slots.live.has(key),
  slotHoldsSession: (key: string) => slots.holding.has(key),
  sendAttention: (key: string, waiting: boolean) => attentionSent.push({ key, waiting }),
  release: (key: string) => slots.released.push(key),
  terminate: (key: string) => {
    slots.terminated.push(key);
    slots.live.delete(key);
  },
}));

import { announceClosedSlot, announceSlotSession } from "../../../src/composables/slotAnnouncements";
import { setActiveKeymap } from "../../../src/composables/activeKeymap";
import { paletteGridView, paletteHost, paletteTerminals } from "../../../src/composables/commandPalette";
import { resetImeComposition } from "../../../src/composables/imeComposition";
import { PAGE_SIZE } from "../../../src/components/gridTabs";
import { whileRemovingWorktree } from "../../../src/components/worktreeRemovals";
import { attachMayTakeFocus } from "../../../src/composables/sortEntrantFocus";
import { connView, holdFocusOnNextAttach, takeAttachFocusHold } from "../../../src/composables/useTerminalConnections";

const uuid = (n: number) => `${String(n % 10).repeat(8)}-aaaa-aaaa-aaaa-aaaaaaaaaaaa`;
// A stored cell's id, kept through the read, so a test can name the slot its terminal is filed under.
const idOf = (uid: number): string => `00000000-0000-4000-8000-${String(uid).padStart(12, "0")}`;
const slotOf = (uid: number): string => cellSlotKey(idOf(uid));
const uidOfSlot = (slot: string | undefined): number => Number(slot?.slice(-12));

// A TerminalGrid stub that reports the props the shortcuts drive, and can raise focus-cell the
// way the real grid does when a terminal takes the cursor.
// The grid decides a pane / the cell's own actions (TerminalGrid.runCellAction); what reaches it from
// a key is what this records.
const cellActions: [string, number][] = [];
const ShortcutGridStub = {
  name: "TerminalGrid",
  props: ["cells", "listRows", "expandedUid", "reorderable"],
  emits: ["focus-cell", "cell-shortcut"],
  setup: (_props: unknown, { expose }: { expose: (e: Record<string, unknown>) => void }) => {
    expose({ runCellAction: (action: string, uid: number) => cellActions.push([action, uid]) > 0, requestClose: () => false });
    return {};
  },
  template: '<div class="shortcut-stub" />',
};

const press = async (key: string) => {
  window.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
  await flushPromises();
};

const DEFAULT_KEYMAP = { "zoom-toggle": "F8", "next-attention": "F9", "zoom-next": "PageDown", "zoom-prev": "PageUp" };

/** Mount a grid of `count` running cells, all on the first page unless `page` says otherwise.
 *  The keymap is applied AFTER mounting because GridView's onMounted loadConfig hydrates it
 *  from /api/config — setting it earlier would be overwritten by the stubbed response. */
const mountShortcutGrid = async (count: number, extra: Record<string, unknown> = {}, keymap: unknown = DEFAULT_KEYMAP) => {
  localStorage.setItem(
    "grid_v2",
    JSON.stringify({
      cells: Array.from({ length: count }, (_, i) => ({ uid: i, id: idOf(i), session: uuid(i), cwd: "/w" })),
      expanded: null,
      page: 0,
      sortMode: "manual",
      ...extra,
    }),
  );
  const w = mount(GridView, {
    global: { stubs: { TerminalGrid: ShortcutGridStub, AppToolbar: ToolbarStub, SettingsModal: SettingsStub } },
  });
  await flushPromises();
  setActiveKeymap(keymap);
  return w;
};

const gridOf = (w: ReturnType<typeof mount>) => w.findComponent(ShortcutGridStub);
const cellOrder = (w: ReturnType<typeof mount>): number[] =>
  gridOf(w)
    .props("cells")
    .map((c: { uid: number }) => c.uid);

// #2265. A two-key sequence through the real handler: the prefix waits with a hint, the next key
// runs the action, and neither key reaches the terminal underneath.
// #2266. The command palette's picks reach the grid only while the grid has the keyboard: over the
// launch panel (or another view) a pick would act on a grid the user is not looking at.
describe("GridView and the command palette", () => {
  // #2465. The terminal a command acts on: the enlarged one, else the one holding the cursor.
  it("tells the palette which terminal a command acts on", async () => {
    const w = await mountShortcutGrid(3, { expanded: 2 });
    expect(paletteTerminals.value?.currentSlotKey()).toBe(slotOf(2));
    w.unmount();
    const tiled = await mountShortcutGrid(3);
    expect(paletteTerminals.value?.currentSlotKey()).toBeNull();
    gridOf(tiled).vm.$emit("focus-cell", 1);
    await flushPromises();
    expect(paletteTerminals.value?.currentSlotKey()).toBe(slotOf(1));
    tiled.unmount();
  });

  // #2458. The palette switches this grid's view and cell order through what it registers.
  it("lets the palette switch its view and its cell order", async () => {
    const w = await mountShortcutGrid(3, { expanded: 0 });
    const view = paletteGridView.value;
    expect(view?.listMode()).toBe(true);
    view?.toggleListMode();
    expect(view?.listMode()).toBe(false);
    expect(view?.sortMode()).toBe("manual");
    view?.setSortMode("auto");
    await flushPromises();
    expect(view?.sortMode()).toBe("auto");
    w.unmount();
    expect(paletteGridView.value).toBeNull();
  });

  // #2446. A terminal row names a cell of THIS grid; going to it enlarges it in place of the enlarged one.
  it("goes to a terminal the palette names", async () => {
    const w = await mountShortcutGrid(4, { expanded: 0 }, { "terminal-new": "F7" });
    expect(paletteTerminals.value?.list().map((terminal) => terminal.uid)).toEqual([0, 1, 2, 3]);
    paletteTerminals.value?.goTo(3);
    await flushPromises();
    expect(gridOf(w).props("expandedUid")).toBe(3);
    w.unmount();
  });

  it("runs a palette pick, and refuses one while the launch panel is open", async () => {
    const w = await mountShortcutGrid(4, {}, { "terminal-new": "F7" });
    paletteHost.value?.run("zoom-toggle");
    await flushPromises();
    expect(gridOf(w).props("expandedUid")).not.toBeNull();
    paletteHost.value?.run("zoom-toggle"); // collapse again
    await flushPromises();
    await press("F7"); // the launch panel takes the keyboard
    paletteHost.value?.run("zoom-toggle");
    await flushPromises();
    expect(gridOf(w).props("expandedUid")).toBeNull();
    w.unmount();
  });
});

describe("GridView two-key sequences", () => {
  const SEQUENCE_KEYMAP = { "zoom-toggle": "Ctrl+k z" };
  const pressCtrlK = async () => {
    const e = new KeyboardEvent("keydown", { key: "k", ctrlKey: true, bubbles: true, cancelable: true });
    window.dispatchEvent(e);
    await flushPromises();
    return e;
  };

  it("enlarges on Ctrl+K then z, and shows what can follow while it waits", async () => {
    const w = await mountShortcutGrid(4, {}, SEQUENCE_KEYMAP);
    const prefix = await pressCtrlK();
    expect(prefix.defaultPrevented).toBe(true); // the prefix never reaches the terminal
    expect(gridOf(w).props("expandedUid")).toBeNull();
    const hint = w.find('[data-testid="prefix-key-hint"]');
    expect(hint.text()).toContain("Ctrl+k");
    // The app sets no font on the page; each surface names its own, or it falls back to serif.
    expect(hint.classes()).toContain("font-sans");
    expect(hint.text()).toContain("z");
    await press("z");
    expect(gridOf(w).props("expandedUid")).not.toBeNull();
    expect(w.find('[data-testid="prefix-key-hint"]').exists()).toBe(false);
    w.unmount();
  });

  it("does nothing on the second key alone", async () => {
    const w = await mountShortcutGrid(4, {}, SEQUENCE_KEYMAP);
    await press("z");
    expect(gridOf(w).props("expandedUid")).toBeNull();
    w.unmount();
  });

  // The grid yields the keyboard to a text field, a modal, the launch panel, another view and an
  // IME confirmation. A wait left pending across that would swallow the next key once the grid has
  // the keyboard back (codex on #2283).
  it("drops the wait when a key goes to a text field instead", async () => {
    const w = await mountShortcutGrid(4, {}, SEQUENCE_KEYMAP);
    await pressCtrlK();
    const input = document.createElement("input");
    document.body.append(input);
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "a", bubbles: true }));
    await flushPromises();
    input.remove();
    expect(w.find('[data-testid="prefix-key-hint"]').exists()).toBe(false);
    await press("z"); // not after a prefix any more
    expect(gridOf(w).props("expandedUid")).toBeNull();
    w.unmount();
  });

  it("ends the wait on Escape without acting", async () => {
    const w = await mountShortcutGrid(4, {}, SEQUENCE_KEYMAP);
    await pressCtrlK();
    await press("Escape");
    expect(w.find('[data-testid="prefix-key-hint"]').exists()).toBe(false);
    await press("z"); // no longer after the prefix
    expect(gridOf(w).props("expandedUid")).toBeNull();
    w.unmount();
  });
});

describe("GridView keyboard shortcuts (#829)", () => {
  beforeEach(() => {
    focused.length = 0;
  });

  // In a hook, not at the end of the test that opens a composition: the IME state is module-level,
  // so a failing assertion before the reset would carry an open composition into the next test and
  // silence its keys instead.
  afterEach(() => resetImeComposition());

  // #4351. The timeline, a cell's whole output, a code block to copy: each covers the page, and none is the grid's to know.
  describe("while a dialog is open", () => {
    const openDialog = (covers?: "cell") => {
      const dialog = document.createElement("div");
      dialog.setAttribute("aria-modal", "true");
      if (covers) dialog.dataset.covers = covers;
      const button = document.createElement("button");
      dialog.append(button);
      dialog.getBoundingClientRect = () => new DOMRect(100, 100, 300, 200); // jsdom lays nothing out
      document.body.append(dialog);
      return { dialog, button };
    };
    const pressOn = async (target: HTMLElement, key: string) => {
      const e = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
      target.dispatchEvent(e);
      await flushPromises();
      return e;
    };
    afterEach(() => document.querySelectorAll("[aria-modal=true]").forEach((dialog) => dialog.remove()));

    it("leaves the terminals behind it alone, from a button in it and from the page", async () => {
      const w = await mountShortcutGrid(3, { expanded: 0 }, { "zoom-next": "PageDown", "terminal-close": "F7" });
      const { dialog, button } = openDialog();
      for (const target of [button, document.body]) {
        expect((await pressOn(target, "PageDown")).defaultPrevented).toBe(false);
        await pressOn(target, "F7");
        expect(gridOf(w).props("expandedUid")).toBe(0);
        expect(cellOrder(w)).toEqual([0, 1, 2]);
      }
      dialog.remove();
      await press("PageDown");
      expect(gridOf(w).props("expandedUid")).toBe(1);
      await press("F7");
      expect(cellOrder(w)).toEqual([0, 2]);
      w.unmount();
    });

    it("refuses a palette pick, and tells the palette so", async () => {
      const w = await mountShortcutGrid(3, { expanded: 0 });
      const { dialog } = openDialog();
      expect(paletteHost.value?.available()).toBe(false);
      paletteHost.value?.run("zoom-next");
      await flushPromises();
      expect(gridOf(w).props("expandedUid")).toBe(0);
      dialog.remove();
      expect(paletteHost.value?.available()).toBe(true);
      paletteHost.value?.run("zoom-next");
      await flushPromises();
      expect(gridOf(w).props("expandedUid")).toBe(1);
      w.unmount();
    });

    it("keeps the keys when it covers one cell only", async () => {
      const w = await mountShortcutGrid(3, { expanded: 0 });
      openDialog("cell");
      await press("PageDown");
      expect(gridOf(w).props("expandedUid")).toBe(1);
      w.unmount();
    });
  });

  // #1890 (codex [P2]). The grid's handler is capture-phase and the panel's Escape is not, so a
  // shortcut bound to Escape ran its action AND left the panel open. The settings modal already
  // takes the keyboard this way — the panel is the same kind of thing.
  it("yields the keyboard to the launch panel: a shortcut bound to Escape closes it instead", async () => {
    const w = await mountShortcutGrid(2, {}, { "terminal-new": "F7", "terminal-close": "Escape" });
    await press("F7"); // opens the launch panel
    expect(w.findComponent({ name: "LaunchPanel" }).exists()).toBe(true);
    await press("Escape");
    expect(w.findComponent({ name: "LaunchPanel" }).exists()).toBe(false); // the panel took it
    expect(gridOf(w).props("cells")).toHaveLength(2); // and terminal-close did NOT run
    w.unmount();
  });

  // The cell header's own `+` is gone (#2353), so this shortcut is the one way left to open the
  // panel already on a terminal's directory. It must start on THAT cell's directory.
  it("terminal-new-here opens the launch panel on the current terminal's directory", async () => {
    const cells = [
      { uid: 0, session: uuid(0), cwd: "/w/first" },
      { uid: 1, session: uuid(1), cwd: "/w/second" },
    ];
    const w = await mountShortcutGrid(2, { cells }, { "terminal-new-here": "F6" });
    gridOf(w).vm.$emit("focus-cell", 1);
    await flushPromises();

    await press("F6");
    const panel = w.findComponent({ name: "LaunchPanel" });
    expect(panel.exists()).toBe(true);
    expect(panel.props("initialDir")).toBe("/w/second");
    w.unmount();
  });

  // #2635: a pane or a cell's own action from a key goes to the grid for the cursor's cell when
  // nothing is enlarged, and for the enlarged one when something is.
  it("hands pane and cell-own shortcuts to the grid, for the cursor's cell or the enlarged one", async () => {
    cellActions.length = 0;
    const w = await mountShortcutGrid(3, {}, { ...DEFAULT_KEYMAP, "pane-prompts": "F6", "terminal-park": "F7" });
    gridOf(w).vm.$emit("focus-cell", 1);
    await flushPromises();
    await press("F6");
    await press("F8"); // enlarge the cursor's cell
    gridOf(w).vm.$emit("focus-cell", 2);
    await flushPromises();
    await press("F7");
    expect(cellActions).toEqual([
      ["pane-prompts", 1],
      ["terminal-park", 1],
    ]);
    w.unmount();
  });

  // A header button asks the grid, and what needs the whole grid comes back as `cell-shortcut`: the
  // launch panel it opens starts on THAT cell's directory, as the shortcut's does.
  it("opens the launch panel on the cell a cell-shortcut names", async () => {
    const cells = [
      { uid: 0, session: uuid(0), cwd: "/w/first" },
      { uid: 1, session: uuid(1), cwd: "/w/second" },
    ];
    const w = await mountShortcutGrid(2, { cells });
    gridOf(w).vm.$emit("cell-shortcut", 1, "terminal-new-here");
    await flushPromises();
    expect(w.findComponent({ name: "LaunchPanel" }).props("initialDir")).toBe("/w/second");
    w.unmount();
  });

  // #3506: what the remote form emits has to become a cell on that host, which the form's own specs stop short of.
  it("places a remote start and a remote resume from the launch panel as cells on that host", async () => {
    const w = await mountShortcutGrid(1, {}, { "terminal-new": "F7" });
    await press("F7");
    w.findComponent({ name: "LaunchPanel" }).vm.$emit("start-remote", { host: "lx", dir: "/srv/new", agent: "codex" });
    await flushPromises();
    await press("F7");
    w.findComponent({ name: "LaunchPanel" }).vm.$emit("resume-remote", { host: "lx", id: uuid(7), cwd: "/srv/old", agent: "codex" });
    await flushPromises();
    const remote = gridOf(w)
      .props("cells")
      .filter((c: { remoteHost?: string }) => c.remoteHost === "lx");
    expect(remote).toMatchObject([
      { remoteHost: "lx", cwd: "/srv/new", agent: "codex", session: null },
      // Asked for by the user, so started again even when it was closed (#4216).
      { remoteHost: "lx", cwd: "/srv/old", agent: "codex", session: uuid(7), opened: true, openedAt: expect.any(Number) },
    ]);
    w.unmount();
  });

  // #2311: moving a terminal from the keyboard (and so from the palette). It moves the cursor's cell
  // one place in manual order, and does nothing in auto / priority order, where the grid decides.
  it("moves the cursor's terminal one place with terminal-move-next / -prev, in manual order only", async () => {
    const w = await mountShortcutGrid(3, {}, { "terminal-move-next": "F6", "terminal-move-prev": "F7" });
    gridOf(w).vm.$emit("focus-cell", 0);
    await flushPromises();
    await press("F6");
    expect(cellOrder(w)).toEqual([1, 0, 2]);
    await press("F7");
    expect(cellOrder(w)).toEqual([0, 1, 2]);
    w.unmount();

    const auto = await mountShortcutGrid(3, { sortMode: "auto" }, { "terminal-move-next": "F6" });
    gridOf(auto).vm.$emit("focus-cell", 0);
    await flushPromises();
    const before = cellOrder(auto);
    await press("F6");
    expect(cellOrder(auto)).toEqual(before);
    auto.unmount();
  });

  // Enlarged, the enlarged terminal is the one that moves, whatever the tiled cursor last held; and
  // on a later page the cursor's cell moves among the cells of the whole list, not page 0's.
  it("moves the enlarged terminal, and the cursor's cell on a later page", async () => {
    const zoomed = await mountShortcutGrid(3, { expanded: 2 }, { "terminal-move-prev": "F7" });
    gridOf(zoomed).vm.$emit("focus-cell", 0);
    await flushPromises();
    await press("F7");
    expect(cellOrder(zoomed)).toEqual([0, 2, 1]);
    zoomed.unmount();

    const paged = await mountShortcutGrid(12, { page: 1 }, { "terminal-move-next": "F6" });
    gridOf(paged).vm.$emit("focus-cell", 10);
    await flushPromises();
    await press("F6");
    expect(cellOrder(paged)).toEqual([9, 11, 10]);
    paged.unmount();
  });

  it("does nothing at all when no keymap is configured — shortcuts are opt-in", async () => {
    // `null`, not `undefined` — passing undefined to a defaulted parameter selects the default.
    const w = await mountShortcutGrid(4, {}, null);
    await press("F8");
    expect(gridOf(w).props("expandedUid")).toBeNull();
    expect(focused).toEqual([]);
    w.unmount();
  });

  it("F8 enlarges, and F8 again collapses", async () => {
    const w = await mountShortcutGrid(4);
    await press("F8");
    expect(gridOf(w).props("expandedUid")).not.toBeNull();
    await press("F8");
    expect(gridOf(w).props("expandedUid")).toBeNull();
    w.unmount();
  });

  it("F8 enlarges the FOCUSED terminal, not the first of the page", async () => {
    const w = await mountShortcutGrid(4);
    gridOf(w).vm.$emit("focus-cell", 2); // the cursor is in cell 2
    await flushPromises();
    await press("F8");
    expect(gridOf(w).props("expandedUid")).toBe(2);
    w.unmount();
  });

  // #2335. The row menu's unread toggle, from the keyboard: the enlarged cell if there is one,
  // else the cell holding the cursor — and only down an open socket, as the row menu offers it.
  it("mark-unread marks the enlarged cell, or the focused one un-zoomed", async () => {
    attentionSent.length = 0;
    const w = await mountShortcutGrid(4, {}, { ...DEFAULT_KEYMAP, "mark-unread": "F5" });
    [1, 2].forEach((uid) =>
      connView.set(slotOf(uid), {
        status: "connected",
        serverCwd: "/w",
        inCopyMode: false,
        copyModeAtTop: false,
        scrolledUpInApp: false,
        heatLevel: 0,
        heatFinales: 0,
        activeAgents: 0,
        isSilent: false,
        sessionEnded: false,
        commandExited: false,
      }),
    );
    gridOf(w).vm.$emit("focus-cell", 2);
    await flushPromises();
    await press("F5");
    expect(attentionSent).toEqual([{ key: slotOf(2), waiting: true }]);
    await press("F8"); // enlarge 2, then move the enlargement to 1
    await press("PageUp");
    await press("F5");
    expect(attentionSent.at(-1)).toEqual({ key: slotOf(1), waiting: true });
    await press("PageUp"); // cell 0: no open socket, so nothing is sent
    await press("F5");
    expect(attentionSent).toHaveLength(2);
    [1, 2].forEach((uid) => connView.delete(slotOf(uid)));
    w.unmount();
  });

  it("keeps the cursor on the same terminal across enlarge and collapse", async () => {
    const w = await mountShortcutGrid(4);
    gridOf(w).vm.$emit("focus-cell", 2);
    await flushPromises();
    await press("F8");
    expect(focused.at(-1)).toBe(slotOf(2));
    await press("F8"); // collapse — the selection must stay on 2, not jump elsewhere
    expect(focused.at(-1)).toBe(slotOf(2));
    w.unmount();
  });

  // The bug that made F9 look dead: with no origin the rotation restarted every press.
  it("F9 advances through terminals instead of picking the same one every time", async () => {
    const w = await mountShortcutGrid(4);
    await press("F9");
    const first = focused.at(-1);
    // Report the focus back the way the real grid does, so the next press has an origin.
    gridOf(w).vm.$emit("focus-cell", uidOfSlot(first));
    await flushPromises();
    await press("F9");
    expect(focused.at(-1)).not.toBe(first);
    w.unmount();
  });

  it("F9 NEVER enlarges or collapses — only F8 changes that", async () => {
    const w = await mountShortcutGrid(4);
    await press("F9");
    expect(gridOf(w).props("expandedUid")).toBeNull(); // still a grid

    await press("F8"); // now zoomed
    const zoomed = gridOf(w).props("expandedUid");
    expect(zoomed).not.toBeNull();
    await press("F9");
    expect(gridOf(w).props("expandedUid")).not.toBeNull(); // still zoomed, just a different cell
    w.unmount();
  });

  // Regression: shortcuts used to be handed the visible page slice, so a cell calling from
  // another page was unreachable and the page maths were computed against the wrong origin.
  it("reaches a terminal on another page, and shows that page", async () => {
    const w = await mountShortcutGrid(PAGE_SIZE + 3, { page: 0 });
    gridOf(w).vm.$emit("focus-cell", PAGE_SIZE - 1); // last cell of page 0
    await flushPromises();
    await press("F9");
    // It moved onto a cell the first page does not contain...
    expect(focused.at(-1)).toBe(slotOf(PAGE_SIZE));
    // ...and that cell is now among the rendered ones.
    expect(
      gridOf(w)
        .props("cells")
        .map((c: { uid: number }) => c.uid),
    ).toContain(PAGE_SIZE);
    w.unmount();
  });

  it("PageDown/PageUp walk the enlarged terminal and stop at the ends", async () => {
    const w = await mountShortcutGrid(4);
    gridOf(w).vm.$emit("focus-cell", 0);
    await flushPromises();
    await press("F8");
    expect(gridOf(w).props("expandedUid")).toBe(0);
    await press("PageDown");
    expect(gridOf(w).props("expandedUid")).toBe(1);
    await press("PageUp");
    expect(gridOf(w).props("expandedUid")).toBe(0);
    await press("PageUp"); // already at the front — stays put
    expect(gridOf(w).props("expandedUid")).toBe(0);
    w.unmount();
  });

  // #2106. The un-zoomed counterpart of the walk above: the cursor moves, the layout does not.
  it("walks the cursor between cells in the tiled grid, and stops at the ends", async () => {
    const w = await mountShortcutGrid(4, {}, { ...DEFAULT_KEYMAP, "focus-next": "F5", "focus-prev": "F6" });
    gridOf(w).vm.$emit("focus-cell", 1);
    await flushPromises();

    await press("F5");
    expect(focused.at(-1)).toBe(slotOf(2));
    gridOf(w).vm.$emit("focus-cell", 2);
    await flushPromises();
    await press("F6");
    expect(focused.at(-1)).toBe(slotOf(1));

    // Never enlarges — the grid is still a grid after both moves (INVARIANT 1).
    expect(gridOf(w).props("expandedUid")).toBeNull();

    gridOf(w).vm.$emit("focus-cell", 3); // the last cell
    await flushPromises();
    const before = focused.length;
    await press("F5");
    expect(focused).toHaveLength(before); // nowhere to go, so the cursor was not moved
    w.unmount();
  });

  it("brings the next page on screen when the walk steps off the page edge", async () => {
    const w = await mountShortcutGrid(PAGE_SIZE + 3, { page: 0 }, { ...DEFAULT_KEYMAP, "focus-next": "F5" });
    gridOf(w).vm.$emit("focus-cell", PAGE_SIZE - 1); // last cell of page 0
    await flushPromises();

    await press("F5");
    expect(focused.at(-1)).toBe(slotOf(PAGE_SIZE));
    expect(
      gridOf(w)
        .props("cells")
        .map((c: { uid: number }) => c.uid),
    ).toContain(PAGE_SIZE);
    w.unmount();
  });

  // CodeRabbit on #2120. Switching page with the tabs leaves no cell holding the cursor — the old
  // page's cells are unmounted, so nothing emits focus-cell and `focusedCellUid` keeps pointing at a
  // cell that is no longer on screen. Walking from that origin sends the user BACK to the page they
  // just left. The fix is at the source: a recorded focus must not outlive the page it was on.
  it("does not walk back to the page just left after switching pages with the tabs", async () => {
    const w = await mountShortcutGrid(PAGE_SIZE + 3, { page: 0 }, { ...DEFAULT_KEYMAP, "focus-next": "F5" });
    gridOf(w).vm.$emit("focus-cell", 0);
    await flushPromises();

    const tabs = w.findAll('nav[aria-label="Grid tabs"] button');
    expect(tabs.length).toBeGreaterThan(1);
    await tabs[1].trigger("click"); // page 2, by hand — nothing there has the cursor
    await flushPromises();

    await press("F5");
    expect(focused.at(-1)).toBe(slotOf(PAGE_SIZE)); // the first terminal ON THIS page
    expect(
      gridOf(w)
        .props("cells")
        .map((c: { uid: number }) => c.uid),
    ).toContain(PAGE_SIZE);
    w.unmount();
  });

  // On the page already shown nothing moves, so the focus request is the jump's only visible effect.
  it("hands the keyboard to a linked terminal on the page already shown", async () => {
    const w = await mountShortcutGrid(3);
    gridOf(w).vm.$emit("focus-cell", 0);
    await flushPromises();
    focused.length = 0;
    await router.push(`/terminals?session=${uuid(2)}`);
    await flushPromises();
    expect(focused).toEqual([slotOf(2)]);
    w.unmount();
  });

  // A jump that turns the page leaves the old page's cell behind, as the tabs do. The target may never take
  // the keyboard (a remote host that is gone), so nothing else would move the cursor off the cell left (#4123).
  it("does not walk back to the page just left after a link jumped to another page", async () => {
    const w = await mountShortcutGrid(PAGE_SIZE + 3, { page: 0 }, { ...DEFAULT_KEYMAP, "focus-next": "F5" });
    gridOf(w).vm.$emit("focus-cell", 0);
    await flushPromises();
    await router.push(`/terminals?session=${uuid(PAGE_SIZE)}`); // uuid() repeats past ten cells
    await flushPromises();
    expect(cellOrder(w)).toContain(PAGE_SIZE);
    focused.length = 0;

    await press("F5");
    expect(focused.at(-1)).toBe(slotOf(PAGE_SIZE)); // the first terminal ON THIS page, not cell 1
    w.unmount();
  });

  // Codex on #2120. `switchPage` returns the state UNCHANGED for the page already shown, so clicking
  // the active tab unmounts nothing and the focused cell is still on screen. Dropping the selection
  // there would take `zoom-toggle`, `next-attention` and `terminal-new-here` with it, for a click
  // that changed nothing. The rule is about what is VISIBLE, not about a tab being clicked.
  it("keeps the selection when the tab clicked is the page already shown", async () => {
    const w = await mountShortcutGrid(PAGE_SIZE + 3, { page: 0 });
    gridOf(w).vm.$emit("focus-cell", 2);
    await flushPromises();

    const tabs = w.findAll('nav[aria-label="Grid tabs"] button');
    await tabs[0].trigger("click"); // page 1, which is already the page on screen
    await flushPromises();

    await press("F8");
    expect(gridOf(w).props("expandedUid")).toBe(2); // still the focused cell, not the page's first
    w.unmount();
  });

  it("does nothing while a terminal is enlarged — the walk belongs to the tiled grid", async () => {
    const w = await mountShortcutGrid(4, {}, { ...DEFAULT_KEYMAP, "focus-next": "F5" });
    gridOf(w).vm.$emit("focus-cell", 0);
    await flushPromises();
    await press("F8"); // enlarge
    const before = focused.length;

    await press("F5");
    expect(gridOf(w).props("expandedUid")).toBe(0); // unchanged
    expect(focused).toHaveLength(before);
    w.unmount();
  });

  it("leaves Shift+PageDown to the terminal when only the bare key is bound", async () => {
    const w = await mountShortcutGrid(4);
    await press("F8");
    const before = gridOf(w).props("expandedUid");
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "PageDown", shiftKey: true, bubbles: true }));
    await flushPromises();
    expect(gridOf(w).props("expandedUid")).toBe(before);
    w.unmount();
  });

  // A key confirming an IME candidate belongs to the IME, not to a shortcut. `gridShortcutFor`
  // already refuses `isComposing`, so the case worth pinning is SAFARI's: compositionend fires
  // BEFORE the confirming keydown, so the flag is false by then and the shortcut used to run
  // (#1353). Anywhere the grid can hear — the shortcut listener is on `window`.
  it("leaves the key that confirms an IME candidate alone", async () => {
    holdClock();
    const w = await mountShortcutGrid(4);
    await press("F8"); // enlarge, so zoom-next has somewhere to go
    const before = gridOf(w).props("expandedUid");

    window.dispatchEvent(new Event("compositionstart"));
    window.dispatchEvent(new Event("compositionend"));
    await press("PageDown");

    expect(gridOf(w).props("expandedUid")).toBe(before);

    // And once the composition is behind us, the same key works again.
    resetImeComposition();
    await press("PageDown");
    expect(gridOf(w).props("expandedUid")).not.toBe(before);
    w.unmount();
  });

  it("ignores an unbound key", async () => {
    const w = await mountShortcutGrid(4);
    await press("F7");
    expect(gridOf(w).props("expandedUid")).toBeNull();
    expect(focused).toEqual([]);
    w.unmount();
  });
});

// A Settings skill button pressed in the GRID opens the skill's session as a grid CELL. It used to
// route to the single view, which put the user on a different screen than the one they pressed the
// button on (reported against #1111's first cut).
const SkillSettingsStub = {
  name: "SettingsModal",
  props: ["cwd", "sessionId"],
  emits: ["launch-skill", "close"],
  template: "<button class=\"launch-theme\" @click=\"$emit('launch-skill', 'mulmoterminal-theme')\" />",
};
const CellsStub = { name: "TerminalGrid", props: ["cells"], template: '<div class="cells-stub" />' };

// A remote cell and a local one carrying the same session id (#4157).
const seedRemoteAndLocalPair = (): void =>
  localStorage.setItem(
    "grid_v2",
    JSON.stringify({
      cells: [
        { uid: 0, session: IDS.idleA, cwd: "/w", remoteHost: "box" },
        { uid: 1, session: IDS.idleA, cwd: "/w" },
      ],
      expanded: null,
      page: 0,
      sortMode: "manual",
    }),
  );
type PairGrid = { props: (name: string) => unknown };
const pairUid = (grid: PairGrid, remote: boolean): number | undefined =>
  (grid.props("cells") as Array<{ uid: number; remoteHost?: string }>).find((c) => (c.remoteHost !== undefined) === remote)?.uid;
const pairSummary = (grid: PairGrid, remote: boolean): string | null | undefined =>
  (grid.props("listRows") as Array<{ uid: number; summary: string | null }>).find((row) => row.uid === pairUid(grid, remote))?.summary;
const detailAnswer = (body: Record<string, string> | null): Response => ({ ok: body !== null, json: async () => body ?? {} }) as Response;
/** Each machine's detail for that session: this one's from `local`, the host's from `remote`, called once per request. */
const stubSessionDetails = (
  remote: () => Response | Promise<Response> = () => detailAnswer({ aiTitle: "on box" }),
  local: Record<string, string> = { aiTitle: "here" },
): void => {
  const realFetch = globalThis.fetch;
  globalThis.fetch = vi.fn(async (url: FetchUrl, init?: RequestInit) => {
    const path = String(url);
    if (path.startsWith(`/api/remote-hosts/box/session/${IDS.idleA}?`)) return remote();
    if (path.startsWith(`/api/session/${IDS.idleA}?`)) return detailAnswer(local);
    return realFetch(url, init);
  }) as typeof fetch;
};
/** An answer that arrives when the test calls the resolver it queued on `pending`. */
const heldAnswer = (pending: ((body: Record<string, string>) => void)[]): Promise<Response> =>
  new Promise<Response>((resolve) => pending.push((body) => resolve(detailAnswer(body))));
/** The roster row's field for the pair's remote (true) or local cell. */
const pairRowField = (grid: PairGrid, remote: boolean, field: "summary" | "prompt"): string | null | undefined =>
  (grid.props("listRows") as Array<{ uid: number; summary: string | null; prompt: string | null }>).find((row) => row.uid === pairUid(grid, remote))?.[field];

describe("GridView skill launch (#1111)", () => {
  const SPAWNED = "cccccccc-cccc-cccc-cccc-cccccccccccc";

  const mountWithSpawn = async () => {
    const spawns: unknown[] = [];
    const realFetch = globalThis.fetch;
    globalThis.fetch = vi.fn(async (url: FetchUrl, init?: RequestInit) => {
      if (String(url).includes("spawnBackgroundChat")) {
        spawns.push(JSON.parse(String(init?.body)));
        return { ok: true, json: async () => ({ jsonData: { chatId: SPAWNED } }) } as Response;
      }
      return realFetch(url, init);
    }) as typeof fetch;
    const w = mountActivated(GridView, {
      global: { stubs: { TerminalGrid: CellsStub, AppToolbar: ToolbarStub, SettingsModal: SkillSettingsStub } },
    });
    await flushPromises();
    await w.find(".open-settings").trigger("click");
    await w.find(".launch-theme").trigger("click");
    await flushPromises();
    return { w, spawns };
  };

  type LaunchedCell = { session: string | null; cwd: string | null; agent?: string };
  const spawnedCells = (w: ReturnType<typeof mount>) => (w.findComponent(CellsStub).props("cells") as LaunchedCell[]).filter((c) => c.session === SPAWNED);

  it("seeds the skill's slash command and shows the session in a cell of its own", async () => {
    const { w, spawns } = await mountWithSpawn();
    // `collection` carries the slash command's word unchecked (#2020): a SKILL's command parses
    // exactly like a collection's, and only the server can tell them apart. It finds no collection
    // under this name and records nothing, so the cell wears no mark — see spawn-collection.ts.
    expect(spawns).toEqual([
      { message: "/mulmoterminal-theme", draft: false, agent: "claude", project: null, collection: "mulmoterminal-theme", reveal: false },
    ]);
    const spawned = spawnedCells(w);
    expect(spawned).toHaveLength(1);
    // Seeded with the directory the server spawns these in, so the cell's header isn't blank while
    // claude boots (/api/config reports it as `cwd`, stubbed to /w above).
    expect(spawned[0].cwd).toBe("/w");
    // Claude is the ABSENT case — an explicit `agent: undefined` does not survive the JSON a
    // persisted cell round-trips, so the key must not be written at all.
    expect("agent" in spawned[0]).toBe(false);
    w.unmount();
  });

  // A spawn follows the Agent Picker's choice (`mt-launch-agent`), and a cell with no
  // agent flag reconnects on Claude's endpoint — so a codex session would attach as claude. The
  // old single-view path got the agent via the opener's `opts`; the grid has to carry it itself.
  // `launchAgent` (the exported ref) is set directly rather than through localStorage + a module
  // reset: resetModules hands the test and the component DIFFERENT copies of useChatLauncher, so
  // the opener one of them registers is invisible to the other.
  it.each(["codex", "antigravity"] as const)("marks the cell with the agent that was spawned (%s)", async (agent) => {
    const { launchAgent } = await import("../../../src/composables/useChatLauncher");
    launchAgent.value = agent;
    try {
      const { w, spawns } = await mountWithSpawn();
      expect(spawns).toEqual([{ message: "/mulmoterminal-theme", draft: false, agent, project: null, collection: "mulmoterminal-theme", reveal: false }]);
      expect(spawnedCells(w)[0].agent).toBe(agent);
      w.unmount();
    } finally {
      launchAgent.value = "claude"; // a module singleton — leaving it set would follow later tests
    }
  });
});

// Two conditions the launch depends on, varied — neither is exercised by the happy path above, and
// both fail as "pressing the button did nothing", which is the complaint that produced this code.
describe("GridView skill launch — capacity and placement (#1111)", () => {
  const SPAWNED = "dddddddd-dddd-dddd-dddd-dddddddddddd";
  // A distinct UUID per cell: parseGridState keeps only cells whose session is a valid one.
  const filledGrid = (count: number) =>
    JSON.stringify({
      cells: Array.from({ length: count }, (_, i) => ({ uid: i, session: `eeeeeeee-eeee-eeee-eeee-${String(i).padStart(12, "0")}`, cwd: "/w" })),
      expanded: null,
      page: 0,
      sortMode: "manual",
    });

  const launchFrom = async (persisted: string | null) => {
    if (persisted) localStorage.setItem("grid_v2", persisted);
    const realFetch = globalThis.fetch;
    globalThis.fetch = vi.fn(async (url: FetchUrl, init?: RequestInit) => {
      if (String(url).includes("spawnBackgroundChat")) return { ok: true, json: async () => ({ jsonData: { chatId: SPAWNED } }) } as Response;
      return realFetch(url, init);
    }) as typeof fetch;
    const w = mountActivated(GridView, {
      global: { stubs: { TerminalGrid: CellsStub, AppToolbar: ToolbarStub, SettingsModal: SkillSettingsStub } },
    });
    await flushPromises();
    await w.find(".open-settings").trigger("click");
    await w.find(".launch-theme").trigger("click");
    await flushPromises();
    return w;
  };

  // A cell appended past the current page is invisible, which is indistinguishable from a button
  // that did nothing. insertCellAfter jumps to the new cell's page; this pins that it does.
  it("shows the new cell on screen when the current page is already full", async () => {
    const w = await launchFrom(filledGrid(9)); // PAGE_SIZE — page 0 has no room left
    const visible = (w.findComponent(CellsStub).props("cells") as Array<{ session: string | null }>).map((c) => c.session);
    expect(visible).toContain(SPAWNED);
    w.unmount();
  });

  // At the cap insertCellAfter drops the cell. It used to fall back to the single view; with that
  // gone the session WAITS — the server clears its unplaced mark only when a cell attaches, so the
  // next load with room adopts it. What must not happen is a cell appearing anyway, which would
  // put two sessions on one slot.
  it("adds no cell when the grid is full, leaving the session to wait", async () => {
    const w = await launchFrom(filledGrid(81)); // MAX_TERMINALS
    const cells = w.findComponent(CellsStub).props("cells") as Array<{ session: string | null }>;
    expect(cells.filter((c) => c.session === SPAWNED)).toEqual([]);
    w.unmount();
  });

  // PR3b: the durable half. A chat spawned while no tab was open — a scheduled task at 3am, the
  // phone, an agent calling the tool from another session — has nowhere to appear once the single
  // view is gone. The grid asks for those on activate and adopts them.
  it("adopts sessions the server spawned while nothing was open", async () => {
    const UNPLACED = "44444444-4444-4444-4444-444444444444";
    const realFetch = globalThis.fetch;
    globalThis.fetch = vi.fn(async (url: FetchUrl, init?: RequestInit) => {
      if (String(url).includes("/api/sessions/unplaced"))
        return { ok: true, json: async () => ({ sessions: [{ id: UNPLACED, agent: "codex", cwd: "/proj" }] }) } as Response;
      return realFetch(url, init);
    }) as typeof fetch;
    const w = mountActivated(GridView, {
      global: { stubs: { TerminalGrid: CellsStub, AppToolbar: ToolbarStub, SettingsModal: SkillSettingsStub } },
    });
    await flushPromises();

    const cells = w.findComponent(CellsStub).props("cells") as Array<{ session: string | null; agent?: string; cwd?: string | null }>;
    const adopted = cells.find((c) => c.session === UNPLACED);
    expect(adopted).toBeDefined();
    // The agent travels with it, or the cell reconnects on the wrong endpoint; so does the cwd it
    // was actually spawned in, rather than this grid's default.
    expect(adopted?.agent).toBe("codex");
    expect(adopted?.cwd).toBe("/proj");
    w.unmount();
  });

  // The sessions placed here are this machine's (#4157): a remote cell carrying the same id is another
  // conversation, so it neither counts as the session's cell nor stops the local one being placed.
  describe("a remote cell with the session's id", () => {
    const remoteHolding = (session: string) =>
      JSON.stringify({ cells: [{ uid: 0, session, cwd: "/w", remoteHost: "box" }], expanded: null, page: 0, sortMode: "manual" });
    const localCellsOf = (w: ReturnType<typeof mount>, session: string) =>
      (w.findComponent(CellsStub).props("cells") as Array<{ session: string | null; remoteHost?: string }>).filter(
        (c) => c.session === session && c.remoteHost === undefined,
      );

    it("does not stop a spawned chat being placed", async () => {
      const w = await launchFrom(remoteHolding(SPAWNED));
      expect(localCellsOf(w, SPAWNED)).toHaveLength(1);
      w.unmount();
    });

    it("does not stop a session the server spawned being adopted", async () => {
      const UNPLACED = "44444444-4444-4444-4444-444444444444";
      localStorage.setItem("grid_v2", remoteHolding(UNPLACED));
      const realFetch = globalThis.fetch;
      globalThis.fetch = vi.fn(async (url: FetchUrl, init?: RequestInit) => {
        if (String(url).includes("/api/sessions/unplaced"))
          return { ok: true, json: async () => ({ sessions: [{ id: UNPLACED, agent: "claude", cwd: "/w" }] }) } as Response;
        return realFetch(url, init);
      }) as typeof fetch;
      const w = mountActivated(GridView, {
        global: { stubs: { TerminalGrid: CellsStub, AppToolbar: ToolbarStub, SettingsModal: SkillSettingsStub } },
      });
      await flushPromises();
      expect(localCellsOf(w, UNPLACED)).toHaveLength(1);
      w.unmount();
    });

    // What the grid says it holds is read by the collection chats, which are this machine's.
    it("is not among the sessions the grid says it holds", async () => {
      const w = await launchFrom(remoteHolding(SPAWNED));
      const { gridSessionIds } = await import("../../../src/composables/collectionTerminalClaim");
      expect(gridSessionIds.value?.filter((id) => id === SPAWNED)).toEqual([SPAWNED]);
      w.unmount();
    });

    // Resuming checks THIS machine's session list against what the grid has open, so a remote cell
    // carrying the id must not make the local conversation look taken. The closed list, which holds
    // entries from both, matches by host as well.
    it("does not make the local session look open, and is open under its host", async () => {
      const w = await launchFrom(remoteHolding(IDS.idleA));
      const { paletteTerminals } = await import("../../../src/composables/commandPalette");
      expect(paletteTerminals.value?.openSessionIds()).not.toContain(IDS.idleA);
      expect(paletteTerminals.value?.openKeys()).toContain(`box/${IDS.idleA}`);
      expect(paletteTerminals.value?.openKeys()).not.toContain(IDS.idleA);
      w.unmount();
    });

    // A launch chip is a directory on THIS machine; a remote cell's cwd is a path on its host, so the
    // same path there must not tint the chip as running here.
    it("does not make its directory look in use on this machine", async () => {
      localStorage.setItem(
        "grid_v2",
        JSON.stringify({
          cells: [
            { uid: 0, session: IDS.idleA, cwd: "/w", remoteHost: "box" },
            { uid: 1, session: IDS.idleB, cwd: "/here" },
            { uid: 2, session: null, cwd: "/not-started" },
          ],
        }),
      );
      const CwdsStub = { name: "TerminalGrid", props: ["cells", "openCwds"], template: '<div class="cwds-stub" />' };
      const w = mountActivated(GridView, { global: { stubs: { TerminalGrid: CwdsStub, AppToolbar: ToolbarStub, SettingsModal: SkillSettingsStub } } });
      await flushPromises();
      expect(w.findComponent(CwdsStub).props("openCwds")).toEqual(["/here"]);
      w.unmount();
    });

    // The roster's per-session details are cached by host and session: each terminal shows what its
    // own host said about it, not the other one's title.
    it("keeps its own roster details, apart from the local cell's", async () => {
      seedRemoteAndLocalPair();
      stubSessionDetails();
      const w = mountActivated(GridView, { global: { stubs: { TerminalGrid: OrderStub, AppToolbar: ToolbarStub, SettingsModal: SkillSettingsStub } } });
      await flushPromises();
      const grid = w.findComponent(OrderStub);
      expect(pairSummary(grid, true)).toBe("on box");
      expect(pairSummary(grid, false)).toBe("here");
      w.unmount();
    });

    // Pruning and closing read the same keys: closing the LOCAL cell must not drop the remote cell's
    // details (they are not fetched again here), and the remote cell closes under its own title.
    it("keeps its details when the local cell closes, and is recorded closed under its own title", async () => {
      seedRemoteAndLocalPair();
      let remoteAnswers = true;
      stubSessionDetails(() => detailAnswer(remoteAnswers ? { aiTitle: "on box" } : null));
      const ClosingStub = {
        name: "TerminalGrid",
        props: ["cells", "listRows"],
        emits: ["close"],
        setup(_props: unknown, { expose }: { expose: (exposed: Record<string, unknown>) => void }) {
          expose({ requestClose: () => false });
        },
        template: '<div class="closing-stub" />',
      };
      const w = mountActivated(GridView, { global: { stubs: { TerminalGrid: ClosingStub, AppToolbar: ToolbarStub, SettingsModal: SkillSettingsStub } } });
      await flushPromises();
      const grid = () => w.findComponent(ClosingStub);
      remoteAnswers = false;
      grid().vm.$emit("close", pairUid(grid(), false));
      await flushPromises();
      expect(pairSummary(grid(), true)).toBe("on box");
      grid().vm.$emit("close", pairUid(grid(), true));
      await flushPromises();
      const stored: unknown = JSON.parse(localStorage.getItem("mt-recently-closed") ?? "[]");
      expect(Array.isArray(stored) ? stored.map((entry: { title?: string }) => entry.title) : null).toEqual(["on box", "here"]);
      w.unmount();
    });

    const ClosablePairStub = {
      name: "TerminalGrid",
      props: ["cells", "listRows"],
      emits: ["close"],
      setup(_props: unknown, { expose }: { expose: (exposed: Record<string, unknown>) => void }) {
        expose({ requestClose: () => false });
      },
      template: '<div class="closable-pair-stub" />',
    };
    // Closing the local cell is what makes the grid ask for every remaining cell's details again.
    const mountPairThenCloseLocal = async (beforeClose: () => void = () => {}) => {
      const w = mountActivated(GridView, { global: { stubs: { TerminalGrid: ClosablePairStub, AppToolbar: ToolbarStub, SettingsModal: SkillSettingsStub } } });
      await flushPromises();
      const grid = () => w.findComponent(ClosablePairStub);
      beforeClose();
      grid().vm.$emit("close", pairUid(grid(), false));
      await flushPromises();
      return { w, grid };
    };

    // A later answer that leaves a field out keeps what the SAME cell had: not the local cell's.
    it("keeps its own earlier prompt when a later answer leaves it out", async () => {
      seedRemoteAndLocalPair();
      const remoteAnswers = [{ aiTitle: "on box", lastPrompt: "asked on box" }, { aiTitle: "on box" }];
      stubSessionDetails(() => detailAnswer(remoteAnswers.shift() ?? null), { aiTitle: "here", lastPrompt: "asked here" });
      const { w, grid } = await mountPairThenCloseLocal();
      expect(remoteAnswers).toEqual([]);
      expect(pairRowField(grid(), true, "prompt")).toBe("asked on box");
      w.unmount();
    });

    // Two requests for the remote cell overlap and the newer answers first: the older is dropped.
    it("drops an older answer that arrives after a newer one", async () => {
      seedRemoteAndLocalPair();
      const pending: ((body: Record<string, string>) => void)[] = [];
      stubSessionDetails(() => heldAnswer(pending));
      const { w, grid } = await mountPairThenCloseLocal();
      expect(pending).toHaveLength(2);
      pending[1]({ aiTitle: "newer" });
      await flushPromises();
      pending[0]({ aiTitle: "older" });
      await flushPromises();
      expect(pairRowField(grid(), true, "summary")).toBe("newer");
      w.unmount();
    });

    it("is not the cell an agent's pane command enlarges", async () => {
      const B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
      localStorage.setItem(
        "grid_v2",
        JSON.stringify({
          cells: [
            { uid: 0, session: B, cwd: "/w", remoteHost: "box" },
            { uid: 1, session: B, cwd: "/w" },
          ],
          expanded: null,
          page: 0,
          sortMode: "manual",
        }),
      );
      const enlarged: number[] = [];
      const PaneStub = {
        name: "TerminalGrid",
        props: ["cells"],
        methods: { enlargeForPane: (uid: number) => enlarged.push(uid) },
        template: '<div class="cells-stub" />',
      };
      const w = mountActivated(GridView, { global: { stubs: { TerminalGrid: PaneStub, AppToolbar: ToolbarStub, SettingsModal: SkillSettingsStub } } });
      await flushPromises();
      const cells = w.findComponent(PaneStub).props("cells") as Array<{ uid: number; remoteHost?: string }>;
      pubsub.handlers.get(PANE_COMMAND_CHANNEL)?.forEach((cb) => cb({ kind: "show", sessionId: B, cwd: "/w", path: "a.md", view: "preview" }));
      await flushPromises();
      expect(enlarged).toEqual([cells.find((c) => c.remoteHost === undefined)?.uid]);
      w.unmount();
    });
  });

  // #4046: a coordinator's worker spawned with `reveal: false` gets its cell without taking the
  // enlarged view from the cell the user is in. The row without the field pins the other side:
  // an ordinary adoption still moves to the new cell.
  describe("an adopted session's reveal", () => {
    const WORKER = "88888888-8888-8888-8888-888888888888";
    const ExpandedStub = { name: "TerminalGrid", props: ["cells", "expandedUid"], template: '<div class="cells-stub" />' };
    const adoptWhileEnlarged = async (row: Record<string, unknown>) => {
      localStorage.setItem("grid_v2", JSON.stringify({ cells: [{ uid: 10, session: IDS.idleA, cwd: "/w" }], expanded: 10, page: 0, sortMode: "manual" }));
      const realFetch = globalThis.fetch;
      globalThis.fetch = vi.fn(async (url: FetchUrl, init?: RequestInit) => {
        if (String(url).includes("/api/sessions/unplaced"))
          return { ok: true, json: async () => ({ sessions: [{ id: WORKER, agent: "claude", cwd: "/w", ...row }] }) } as Response;
        return realFetch(url, init);
      }) as typeof fetch;
      const w = mountActivated(GridView, {
        global: { stubs: { TerminalGrid: ExpandedStub, AppToolbar: ToolbarStub, SettingsModal: SkillSettingsStub } },
      });
      await flushPromises();
      const grid = w.findComponent(ExpandedStub);
      const cells = grid.props("cells") as Array<{ uid: number; session: string | null }>;
      const adopted = cells.find((c) => c.session === WORKER);
      // The saved uid is not kept across a load, so the user's cell is found by its session.
      const userCell = cells.find((c) => c.session === IDS.idleA);
      const expandedUid: unknown = grid.props("expandedUid");
      w.unmount();
      return { adopted, userCell, expandedUid };
    };

    it("keeps the enlarged cell for reveal: false", async () => {
      const { adopted, userCell, expandedUid } = await adoptWhileEnlarged({ reveal: false });
      expect(adopted).toBeDefined();
      expect(userCell).toBeDefined();
      expect(expandedUid).toBe(userCell?.uid);
    });

    it("moves to the new cell when the row does not say otherwise", async () => {
      const { adopted, expandedUid } = await adoptWhileEnlarged({});
      expect(adopted).toBeDefined();
      expect(expandedUid).toBe(adopted?.uid);
    });

    // Codex, on this PR. The roster parks every cell LIVE, and attaching a terminal focuses it, so an
    // unrevealed worker mounting off-screen took the keyboard: the next key went to a session the
    // user could not see. Each stub terminal here does what attach does on mount — focus itself
    // unless a hold says otherwise — and the spawn arrives on the live push while the user types.
    describe("keyboard focus", () => {
      const AttachingTerm = defineComponent({
        props: { session: { type: String, default: null }, cellId: { type: String, required: true } },
        mounted() {
          if (!takeAttachFocusHold(cellSlotKey(this.cellId))) (this.$el as HTMLElement).focus();
        },
        template: '<textarea :data-session="session" />',
      });
      // The user's cell may also hold a memo input that closes when it loses focus, as the real one
      // does; that is the case a hand-back after the fact could not undo.
      const AttachingGrid = {
        name: "TerminalGrid",
        components: { AttachingTerm },
        props: ["cells"],
        data: () => ({ memoOpen: true }),
        template:
          '<div><input v-if="memoOpen" class="memo" @blur="memoOpen = false" /><AttachingTerm v-for="c in cells" :key="c.uid" :session="c.session" :cell-id="c.id" /></div>',
      };
      const SECOND = "99999999-9999-9999-9999-999999999999";
      // A tiled first page with no room left, the user's cell first.
      const fullFirstPage = () =>
        Array.from({ length: 9 }, (_, i) => ({ uid: i, session: i === 0 ? IDS.idleA : `${String(i).repeat(8)}-cccc-cccc-cccc-cccccccccccc`, cwd: "/w" }));
      const isSessionCell = (session: string) => (cell: unknown) => isRecord(cell) && cell.session === session;
      // The id the grid gave a session's cell, read from what it saved.
      const savedCellIdOf = (session: string): string | null => {
        const saved: unknown = JSON.parse(localStorage.getItem("grid_v2") ?? "{}");
        const cells: unknown[] = isRecord(saved) && Array.isArray(saved.cells) ? saved.cells : [];
        const cell = cells.find(isSessionCell(session));
        return isRecord(cell) && typeof cell.id === "string" ? cell.id : null;
      };
      const afterLiveSpawn = async (spawned: Array<Record<string, unknown>>, opts: { focusMemo?: boolean; persisted?: string } = {}) => {
        localStorage.setItem(
          "grid_v2",
          opts.persisted ?? JSON.stringify({ cells: [{ uid: 10, session: IDS.idleA, cwd: "/w" }], expanded: 10, page: 0, sortMode: "manual" }),
        );
        let rows: Array<Record<string, unknown>> = [];
        const realFetch = globalThis.fetch;
        globalThis.fetch = vi.fn(async (url: FetchUrl, init?: RequestInit) => {
          if (String(url).includes("/api/sessions/unplaced")) return { ok: true, json: async () => ({ sessions: rows }) } as Response;
          return realFetch(url, init);
        }) as typeof fetch;
        const w = mountActivated(GridView, {
          attachTo: document.body,
          global: { stubs: { TerminalGrid: AttachingGrid, AppToolbar: ToolbarStub, SettingsModal: SkillSettingsStub } },
        });
        await flushPromises();
        if (opts.focusMemo) w.find<HTMLInputElement>("input.memo").element.focus();
        else w.find<HTMLTextAreaElement>(`textarea[data-session="${IDS.idleA}"]`).element.focus();
        rows = spawned.map((row) => ({ agent: "claude", cwd: "/w", ...row }));
        pubsub.push("sessions", { id: String(spawned[0]?.id), working: false, event: "created" });
        await flushPromises();
        const mounted = (id: unknown) => w.find(`textarea[data-session="${String(id)}"]`).exists();
        const active = document.activeElement as HTMLElement | null;
        const focused = active?.classList.contains("memo") ? "memo" : (active?.dataset.session ?? null);
        const memoOpen = w.find("input.memo").exists();
        w.unmount();
        return { mounted, focused, memoOpen };
      };

      it("stays on the user's cell when an unrevealed worker mounts", async () => {
        const { mounted, focused } = await afterLiveSpawn([{ id: WORKER, reveal: false }]);
        expect(mounted(WORKER)).toBe(true);
        expect(focused).toBe(IDS.idleA);
      });

      it("goes to a revealed cell, which is the one the user is moved to", async () => {
        const { mounted, focused } = await afterLiveSpawn([{ id: WORKER }]);
        expect(mounted(WORKER)).toBe(true);
        expect(focused).toBe(WORKER);
      });

      it("goes to the revealed cell of a mixed sweep, whichever order the rows came in", async () => {
        const revealedFirst = await afterLiveSpawn([{ id: WORKER }, { id: SECOND, reveal: false }]);
        expect(revealedFirst.focused).toBe(WORKER);
        const unrevealedFirst = await afterLiveSpawn([{ id: SECOND, reveal: false }, { id: WORKER }]);
        expect(unrevealedFirst.focused).toBe(WORKER);
      });

      // A tiled grid keeps its page, so a worker added past it does not mount in that render. It can
      // still come on screen with nobody asking (a sort fact that arrives late), so its hold waits.
      it("keeps the hold of a worker that lands on a page not on screen", async () => {
        const nine = fullFirstPage();
        const { mounted } = await afterLiveSpawn([{ id: WORKER, reveal: false }], {
          persisted: JSON.stringify({ cells: nine, expanded: null, page: 0, sortMode: "manual" }),
        });
        expect(mounted(WORKER)).toBe(false);
        const workerId = savedCellIdOf(WORKER);
        expect(workerId).not.toBeNull();
        expect(takeAttachFocusHold(cellSlotKey(workerId ?? ""))).toBe(true);
      });

      it("leaves a focused input open, so nothing it does on blur runs", async () => {
        const { focused, memoOpen } = await afterLiveSpawn([{ id: WORKER, reveal: false }], { focusMemo: true });
        expect(focused).toBe("memo");
        expect(memoOpen).toBe(true);
      });
    });
  });

  // The live half of the same thing, and the one the user actually hits: the phone starts a chat
  // while the host is SITTING on the grid. The route never changes, so the sweep above never runs
  // and the live agent has no cell until something else forces a route change or a reload. The
  // spawn publishes `event: "created"` on the sessions channel — sweep on that.
  it.each([
    ["is started", (id: string) => pubsub.push("sessions", { id, working: false, event: "created" })],
    ["is to get a cell, whatever its agent told of its start", (id: string) => pubsub.push("session-unplaced", { sessionId: id })],
  ])("adopts a session that %s while the user is already on the grid", async (_when, tell) => {
    const LIVE = "66666666-6666-6666-6666-666666666666";
    let rows: Array<{ id: string; agent: string; cwd: string }> = [];
    const realFetch = globalThis.fetch;
    globalThis.fetch = vi.fn(async (url: FetchUrl, init?: RequestInit) => {
      if (String(url).includes("/api/sessions/unplaced")) return { ok: true, json: async () => ({ sessions: rows }) } as Response;
      return realFetch(url, init);
    }) as typeof fetch;
    const w = mountActivated(GridView, {
      global: { stubs: { TerminalGrid: CellsStub, AppToolbar: ToolbarStub, SettingsModal: SkillSettingsStub } },
    });
    await flushPromises(); // the mount sweep: nothing waiting yet
    expect((w.findComponent(CellsStub).props("cells") as Array<{ session: string | null }>).some((c) => c.session === LIVE)).toBe(false);

    // The phone starts a chat: the server marks it unplaced and publishes the spawn.
    rows = [{ id: LIVE, agent: "claude", cwd: "/proj" }];
    tell(LIVE);
    await flushPromises();

    const cells = w.findComponent(CellsStub).props("cells") as Array<{ session: string | null; cwd?: string | null }>;
    expect(cells.find((c) => c.session === LIVE)?.cwd).toBe("/proj");
    w.unmount();
  });

  // Codex, on this PR. A create landing while a sweep is already in flight used to be dropped by
  // the one-at-a-time guard — and the in-flight answer was generated BEFORE the session was marked,
  // so it does not contain it either. The session then waits for a route change or a reload, which
  // is the bug this whole path exists to remove. The deferred trigger must be re-asked.
  it("re-sweeps for a create that arrived while a sweep was in flight", async () => {
    const LATE = "77777777-7777-7777-7777-777777777777";
    // Each sweep takes the next answer: the first was generated before the phone's spawn.
    const answers: Array<Array<{ id: string; agent: string; cwd: string }>> = [[], [{ id: LATE, agent: "claude", cwd: "/proj" }]];
    let release: (() => void) | null = null;
    const realFetch = globalThis.fetch;
    globalThis.fetch = vi.fn(async (url: FetchUrl, init?: RequestInit) => {
      if (String(url).includes("/api/sessions/unplaced")) {
        const sessions = answers.shift() ?? [];
        // Hold the FIRST sweep open so the push below lands mid-flight.
        if (release === null && sessions.length === 0) await new Promise<void>((r) => (release = r));
        return { ok: true, json: async () => ({ sessions }) } as Response;
      }
      return realFetch(url, init);
    }) as typeof fetch;
    const w = mountActivated(GridView, {
      global: { stubs: { TerminalGrid: CellsStub, AppToolbar: ToolbarStub, SettingsModal: SkillSettingsStub } },
    });
    await flushPromises(); // the mount sweep is now parked inside its fetch

    pubsub.push("sessions", { id: LATE, working: false, event: "created" }); // refused, but remembered
    await flushPromises();
    expect((w.findComponent(CellsStub).props("cells") as Array<{ session: string | null }>).some((c) => c.session === LATE)).toBe(false);

    (release as unknown as () => void)(); // the stale answer lands — empty, as the server saw it
    await flushPromises();

    const cells = w.findComponent(CellsStub).props("cells") as Array<{ session: string | null }>;
    expect(cells.some((c) => c.session === LATE)).toBe(true);
    w.unmount();
  });

  // CodeRabbit, on this PR. pub/sub replays room membership on reconnect but not the events missed
  // while the socket was down, so a spawn during the outage raises no "created" anyone still hears.
  it("sweeps on every pub/sub connection, the first included", async () => {
    const MISSED = "88888888-8888-8888-8888-888888888888";
    let rows: Array<{ id: string; agent: string; cwd: string }> = [];
    const realFetch = globalThis.fetch;
    globalThis.fetch = vi.fn(async (url: FetchUrl, init?: RequestInit) => {
      if (String(url).includes("/api/sessions/unplaced")) return { ok: true, json: async () => ({ sessions: rows }) } as Response;
      return realFetch(url, init);
    }) as typeof fetch;
    const w = mountActivated(GridView, {
      global: { stubs: { TerminalGrid: CellsStub, AppToolbar: ToolbarStub, SettingsModal: SkillSettingsStub } },
    });
    await flushPromises();

    rows = [{ id: MISSED, agent: "claude", cwd: "/proj" }]; // spawned while the socket was down
    pubsub.reconnect();
    await flushPromises();

    const cells = w.findComponent(CellsStub).props("cells") as Array<{ session: string | null }>;
    expect(cells.some((c) => c.session === MISSED)).toBe(true);
    w.unmount();
  });

  // The same channel carries every working/waiting/closed push — several a turn, per session. A
  // sweep on each would refetch constantly to learn nothing.
  it("does not sweep on activity pushes, only on a spawn", async () => {
    let asked = 0;
    const realFetch = globalThis.fetch;
    globalThis.fetch = vi.fn(async (url: FetchUrl, init?: RequestInit) => {
      if (String(url).includes("/api/sessions/unplaced")) {
        asked++;
        return { ok: true, json: async () => ({ sessions: [] }) } as Response;
      }
      return realFetch(url, init);
    }) as typeof fetch;
    const w = mountActivated(GridView, {
      global: { stubs: { TerminalGrid: CellsStub, AppToolbar: ToolbarStub, SettingsModal: SkillSettingsStub } },
    });
    await flushPromises();
    expect(asked).toBe(1); // the mount sweep

    pubsub.push("sessions", { id: SPAWNED, working: true, event: null });
    pubsub.push("sessions", { id: SPAWNED, working: false, waiting: true, event: "Notification" });
    pubsub.push("sessions", { id: SPAWNED, working: false, event: "closed" });
    await flushPromises();

    expect(asked).toBe(1);
    w.unmount();
  });

  // CodeRabbit, on this PR. onActivated fires again when the user leaves the grid and comes
  // straight back. Both runs read `cells` before either inserts, so the per-row guard cannot see
  // the other — and the same unplaced session gets two cells fighting over one socket.
  it("runs one adoption sweep at a time", async () => {
    let asked = 0;
    const realFetch = globalThis.fetch;
    globalThis.fetch = vi.fn(async (url: FetchUrl, init?: RequestInit) => {
      if (String(url).includes("/api/sessions/unplaced")) {
        asked++;
        return new Promise<Response>(() => {}); // never resolves: both activations are in flight
      }
      return realFetch(url, init);
    }) as typeof fetch;

    const holder = defineComponent({
      props: { show: { type: Boolean, default: true } },
      render() {
        return h(KeepAlive, null, [this.show ? h(GridView) : h("div")]);
      },
    });
    const w = mount(holder, {
      props: { show: true },
      global: { stubs: { TerminalGrid: CellsStub, AppToolbar: ToolbarStub, SettingsModal: SkillSettingsStub } },
    });
    await flushPromises();
    expect(asked).toBe(1);

    await w.setProps({ show: false }); // deactivate
    await w.setProps({ show: true }); // ...and straight back
    await flushPromises();

    expect(asked).toBe(1); // the first sweep is still in flight, so the second is refused
    w.unmount();
  });

  it("does not adopt a session it already has a cell for", async () => {
    // The server clears the mark when a cell attaches, but this tab may still be holding a cell
    // whose attach has not landed. Two cells for one session fight over its socket.
    const DUPE = "55555555-5555-5555-5555-555555555555";
    localStorage.setItem("grid_v2", JSON.stringify({ cells: [{ uid: 3, session: DUPE, cwd: "/w" }], expanded: null, page: 0, sortMode: "manual" }));
    const realFetch = globalThis.fetch;
    globalThis.fetch = vi.fn(async (url: FetchUrl, init?: RequestInit) => {
      if (String(url).includes("/api/sessions/unplaced"))
        return { ok: true, json: async () => ({ sessions: [{ id: DUPE, agent: "claude", cwd: "/w" }] }) } as Response;
      return realFetch(url, init);
    }) as typeof fetch;
    const w = mountActivated(GridView, {
      global: { stubs: { TerminalGrid: CellsStub, AppToolbar: ToolbarStub, SettingsModal: SkillSettingsStub } },
    });
    await flushPromises();

    const cells = w.findComponent(CellsStub).props("cells") as Array<{ session: string | null }>;
    expect(cells.filter((c) => c.session === DUPE)).toHaveLength(1);
    w.unmount();
  });

  // What the seeded collection is FOR: a Canvas that opens by itself does so only beside an enlarged
  // cell, so a card placed into a tiled one is two gestures away and invisible until both are made. Reported
  // live — the card was landing correctly and looked like a feature that did nothing.
  it("enlarges the placed cell and opens its Canvas when a collection was seeded", async () => {
    const { placeSpawnedChat } = await import("../../../src/composables/useSpawnedChat");
    const opened: number[] = [];
    const CanvasGridStub = {
      name: "TerminalGrid",
      props: ["cells", "expandedUid"],
      template: '<div class="canvas-stub" />',
      setup: (_: unknown, { expose }: { expose: (api: Record<string, unknown>) => void }) => {
        expose({ openCanvasFor: (uid: number) => opened.push(uid) });
        return () => {};
      },
    };
    const w = mountActivated(GridView, {
      global: { stubs: { TerminalGrid: CanvasGridStub, AppToolbar: ToolbarStub, SettingsModal: SkillSettingsStub } },
    });
    await flushPromises();

    placeSpawnedChat({ id: SPAWNED, agent: "claude", draft: false, canvas: true });
    await flushPromises();

    // The uid of the cell just placed for THIS session — not a guess at the counter.
    const cells = w.findComponent(CanvasGridStub).props("cells") as Array<{ uid: number; session: string | null }>;
    const placedUid = cells.find((c) => c.session === SPAWNED)?.uid;
    expect(placedUid).toBeDefined();
    expect(opened).toEqual([placedUid]);
    // Its cell is there already, so the grid stays as the user has arranged it.
    placeSpawnedChat({ id: SPAWNED, agent: "claude", draft: false, canvas: true });
    await flushPromises();
    expect(opened).toEqual([placedUid]);
    w.unmount();
  });

  type PlacedCell = { uid: number; id: string; session: string | null; cwd: string | null; opened?: boolean; openedAt?: number; agent?: string };
  const WORKTREE = "/w/.worktrees/issue-7";
  const mountCells = async () => {
    const w = mountActivated(GridView, { global: { stubs: { TerminalGrid: CellsStub, AppToolbar: ToolbarStub, SettingsModal: SkillSettingsStub } } });
    await flushPromises();
    return { w, cells: () => w.findComponent(CellsStub).props("cells") as PlacedCell[] };
  };
  const stored = { uid: 0, id: "00000000-0000-4000-8000-0000000000fe", session: SPAWNED, cwd: "/w", launcher: null, openedAt: 1 };
  const storeCell = (cell: object) => localStorage.setItem("grid_v2", JSON.stringify({ cells: [cell], expanded: null, page: 0, sortMode: "manual" }));

  // A session that ended is found only from its own directory, and goes on only when the user opens it (#4231).
  it.each<{ agent: "claude" | "codex"; stored: string | undefined }>([
    { agent: "claude", stored: undefined },
    { agent: "codex", stored: "codex" },
  ])("opens an issue's $agent session in the worktree it was found in", async ({ agent, stored: kept }) => {
    const { placeSpawnedChat } = await import("../../../src/composables/useSpawnedChat");
    const { w, cells } = await mountCells();
    const before = Date.now();
    placeSpawnedChat({ id: SPAWNED, agent, draft: false, resumedIn: WORKTREE });
    await flushPromises();
    const placed = cells().find((c) => c.session === SPAWNED);
    expect(placed?.agent).toBe(kept);
    expect(placed).toMatchObject({ cwd: WORKTREE, opened: true });
    expect(placed?.openedAt).toBeGreaterThanOrEqual(before);
    w.unmount();
  });

  it("does not count a chat the server just started as opened by the user", async () => {
    const { placeSpawnedChat } = await import("../../../src/composables/useSpawnedChat");
    const { w, cells } = await mountCells();
    placeSpawnedChat({ id: SPAWNED, agent: "claude", draft: false });
    await flushPromises();
    const placed = cells().find((c) => c.session === SPAWNED);
    expect(placed).toBeDefined();
    expect(placed).not.toHaveProperty("opened");
    expect(placed).not.toHaveProperty("openedAt");
    w.unmount();
  });

  type Terminal = "none" | "without its session" | "with its session";
  const withTerminal = (cellId: string, terminal: Terminal) => {
    const slot = cellSlotKey(cellId);
    slots.released.length = 0;
    if (terminal !== "none") slots.live.add(slot);
    if (terminal === "with its session") slots.holding.add(slot);
  };
  const forgetTerminal = (cellId: string) => [slots.live, slots.holding].forEach((set) => set.delete(cellSlotKey(cellId)));
  const reopen = async (more: { resumedIn?: string } = { resumedIn: WORKTREE }) => {
    const { placeSpawnedChat } = await import("../../../src/composables/useSpawnedChat");
    placeSpawnedChat({ id: SPAWNED, agent: "claude", draft: false, ...more });
    await flushPromises();
  };

  it.each<{ name: string; more: { resumedIn?: string }; terminal: Terminal }>([
    { name: "a chat just started", more: {}, terminal: "none" },
    { name: "a chat just started, its terminal stopped", more: {}, terminal: "without its session" },
    { name: "a reopened session whose terminal is connected", more: { resumedIn: WORKTREE }, terminal: "with its session" },
  ])("leaves the cell already here as it is for $name", async ({ more, terminal }) => {
    storeCell(stored);
    withTerminal(stored.id, terminal);
    const { w, cells } = await mountCells();
    await reopen(more);
    expect(cells()).toEqual([stored]);
    expect(slots.released).toEqual([]);
    forgetTerminal(stored.id);
    w.unmount();
  });

  it.each<Terminal>(["none", "without its session"])("opens the session again in place of a cell whose terminal is: %s", async (terminal) => {
    storeCell({ ...stored, agent: "codex", account: "second" });
    withTerminal(stored.id, terminal);
    const { w, cells } = await mountCells();
    await reopen();
    expect(cells()).toHaveLength(1);
    expect(cells()[0]).toMatchObject({ session: SPAWNED, cwd: WORKTREE, opened: true, agent: "codex", account: "second" });
    expect(cells()[0]?.id).not.toBe(stored.id);
    expect(cells()[0]?.uid).not.toBe(stored.uid);
    expect(slots.released).toEqual([cellSlotKey(stored.id)]);
    forgetTerminal(stored.id);
    w.unmount();
  });

  // Its terminal has ended, but the cell still waits for the answer, and the directory is going.
  it("leaves a cell alone while its worktree is being removed", async () => {
    storeCell(stored);
    withTerminal(stored.id, "none");
    const { w, cells } = await mountCells();
    let settle = () => {};
    const removal = whileRemovingWorktree(cellSlotKey(stored.id), () => new Promise<void>((done) => (settle = done)));
    await reopen();
    expect(cells()).toEqual([stored]);
    settle();
    await removal;
    await reopen();
    expect(cells()[0]).toMatchObject({ opened: true });
    w.unmount();
  });

  // A cell connects by being mounted, and a tiled grid mounts the page on screen only.
  it.each([
    { name: "one already here", here: true },
    { name: "a new one", here: false },
  ])("shows the page of the reopened cell: $name", async ({ here }) => {
    const others = Array.from({ length: 9 }, (_, i) => ({ uid: i, id: idOf(i), session: uuid(100 + i), cwd: "/w" }));
    const cells = here ? [...others, { ...stored, uid: 9 }] : others;
    localStorage.setItem("grid_v2", JSON.stringify({ cells, expanded: null, page: 0, sortMode: "manual" }));
    const { w, cells: onScreen } = await mountCells();
    expect(onScreen().some((c) => c.session === SPAWNED)).toBe(false);
    await reopen();
    expect(onScreen().map((c) => c.session)).toEqual([SPAWNED]);
    w.unmount();
  });

  // Its new number has no status until the grid holds it, and an auto sort puts a waiting session first.
  it.each([
    { name: "one already here", here: true },
    { name: "a new one", here: false },
  ])("shows the page a sort puts the reopened cell on: $name", async ({ here }) => {
    const others = Array.from({ length: 9 }, (_, i) => ({ uid: i, id: idOf(i), session: uuid(100 + i), cwd: "/w" }));
    const cells = here ? [...others, { ...stored, uid: 9, session: IDS.blocked }] : others;
    localStorage.setItem("grid_v2", JSON.stringify({ cells, expanded: null, page: 1, sortMode: "auto" }));
    const { w, cells: onScreen } = await mountCells();
    const { placeSpawnedChat } = await import("../../../src/composables/useSpawnedChat");
    placeSpawnedChat({ id: IDS.blocked, agent: "claude", draft: false, resumedIn: WORKTREE });
    await flushPromises();
    expect(onScreen()[0]).toMatchObject({ session: IDS.blocked, opened: true });
    w.unmount();
  });

  // Neither the page shown before nor the one of its place in the manual order. Every terminal there takes the keyboard as it
  // mounts, so the chat has to be given it, unless another screen stays in front.
  it.each([
    { name: "in front", more: {}, options: undefined, takesKeyboard: true },
    { name: "behind another screen", more: { behind: true }, options: { reveal: false }, takesKeyboard: false },
  ])("shows the page a sort puts a chat just started on: $name", async ({ more, options, takesKeyboard }) => {
    const cells = Array.from({ length: 10 }, (_, i) => ({ uid: i, id: idOf(i), session: uuid(100 + i), cwd: "/w" }));
    localStorage.setItem("grid_v2", JSON.stringify({ cells, expanded: null, page: 1, sortMode: "auto" }));
    const { w, cells: onScreen } = await mountCells();
    expect(onScreen()).toHaveLength(1);
    focused.length = 0;
    const { placeSpawnedChat } = await import("../../../src/composables/useSpawnedChat");
    placeSpawnedChat({ id: IDS.blocked, agent: "claude", draft: false, ...more }, options);
    await flushPromises();
    expect(onScreen()).toHaveLength(9);
    expect(onScreen()[0]).toMatchObject({ session: IDS.blocked });
    expect(focused).toEqual(takesKeyboard ? [cellSlotKey(onScreen()[0]?.id ?? "")] : []);
    w.unmount();
  });

  describe("under a screen that stays in front", () => {
    // Each terminal focuses itself as it mounts, unless the grid has said otherwise.
    const Term = defineComponent({
      props: { uid: { type: Number, required: true } },
      mounted() {
        const el = this.$el as HTMLElement;
        if (attachMayTakeFocus(el)) el.focus();
      },
      template: '<textarea :data-uid="uid" />',
    });
    const FocusingGrid = {
      name: "TerminalGrid",
      components: { Term },
      props: ["cells"],
      template: '<div><Term v-for="c in cells" :key="c.uid" :uid="c.uid" /></div>',
    };
    const cellsOf = (count: number) => Array.from({ length: count }, (_, i) => ({ uid: i, id: idOf(i), session: uuid(100 + i), cwd: "/w" }));
    const startUnder = async (cells: object[], more: object, expanded: number | null = null) => {
      localStorage.setItem("grid_v2", JSON.stringify({ cells, expanded, page: 0, sortMode: "manual" }));
      const w = mountActivated(GridView, {
        attachTo: document.body,
        global: { stubs: { TerminalGrid: FocusingGrid, AppToolbar: ToolbarStub, SettingsModal: SkillSettingsStub } },
      });
      await flushPromises();
      w.findComponent(FocusingGrid).vm.$emit("focus-cell", 0);
      const front = document.body.appendChild(document.createElement("input"));
      front.focus();
      const { placeSpawnedChat } = await import("../../../src/composables/useSpawnedChat");
      placeSpawnedChat({ id: SPAWNED, agent: "claude", draft: false, ...more }, { reveal: false });
      await flushPromises();
      const shown = () => (w.findComponent(FocusingGrid).props("cells") as PlacedCell[]).map((c) => c.uid);
      const done = () => [w.unmount(), front.remove()];
      return { front, shown, done };
    };
    const stoppedAt = (index: number, count: number) => cellsOf(count).map((c, i) => (i === index ? { ...stored, uid: i } : c));

    it.each([
      { name: "a cell opened again", cells: stoppedAt(9, 11), resumedIn: WORKTREE, shows: [11, 10] },
      { name: "a new cell", cells: cellsOf(10), resumedIn: undefined, shows: [9, 10] },
    ])("no terminal of the page it turns to takes the keyboard: $name", async ({ cells, resumedIn, shows }) => {
      const { front, shown, done } = await startUnder(cells, { ...(resumedIn ? { resumedIn } : {}), behind: true });
      expect(shown()).toEqual(shows);
      expect(document.activeElement).toBe(front);
      done();
    });

    it("the terminal takes the keyboard when nothing stays in front", async () => {
      const { front, done } = await startUnder(cellsOf(10), {});
      expect(document.activeElement).not.toBe(front);
      done();
    });

    it("an enlarged grid keeps the keyboard in front too", async () => {
      const { front, done } = await startUnder(stoppedAt(1, 3), { resumedIn: WORKTREE, behind: true }, 0);
      expect(document.activeElement).toBe(front);
      done();
    });

    // The selection the shortcuts act on would otherwise be a terminal of the page before.
    it.each([
      { name: "drops the selection with its page", cells: stoppedAt(9, 10), marks: false },
      { name: "keeps a selection still on screen", cells: stoppedAt(8, 9), marks: true },
    ])("$name", async ({ cells, marks }) => {
      const { done } = await startUnder(cells, { resumedIn: WORKTREE, behind: true });
      expect(paletteTerminals.value?.currentSlotKey()).toBe(marks ? cellSlotKey(idOf(0)) : null);
      done();
    });
  });

  // #4232: two cells for one session take it from each other. A cell on a page not shown since the load has not
  // connected, so the launch forms offer its session as one nobody has.
  describe("a session resumed that has a cell in this grid", () => {
    const resumeFromPanel = async (w: Awaited<ReturnType<typeof mountCells>>["w"], event: string, value: object) => {
      w.findComponent(ToolbarStub).vm.$emit("add-terminal");
      await flushPromises();
      w.findComponent({ name: "LaunchPanel" }).vm.$emit(event, value);
      await flushPromises();
    };
    const storedCells = (): PlacedCell[] => JSON.parse(localStorage.getItem("grid_v2") ?? "{}").cells;
    const storeBehind = (cell: object) => {
      const others = Array.from({ length: 9 }, (_, i) => ({ uid: i, id: idOf(i), session: uuid(100 + i), cwd: "/w" }));
      localStorage.setItem("grid_v2", JSON.stringify({ cells: [...others, { ...stored, uid: 9, ...cell }], expanded: null, page: 0, sortMode: "manual" }));
    };
    const local = { event: "resume", cell: {}, value: { id: SPAWNED, cwd: WORKTREE, agent: "claude" } };
    const remote = { event: "resume-remote", cell: { remoteHost: "lx" }, value: { host: "lx", id: SPAWNED, cwd: WORKTREE, agent: "claude" } };

    it.each([
      { name: "this machine's, not connected", ...local, terminal: "none" as const, reopened: true },
      { name: "a remote host's, not connected", ...remote, terminal: "none" as const, reopened: true },
      { name: "this machine's, connected", ...local, terminal: "with its session" as const, reopened: false },
      { name: "a remote host's, connected", ...remote, terminal: "with its session" as const, reopened: false },
    ])("goes to that cell and closes the panel: $name", async ({ event, cell, value, terminal, reopened }) => {
      storeBehind(cell);
      withTerminal(stored.id, terminal);
      const { w, cells: onScreen } = await mountCells();
      await resumeFromPanel(w, event, value);
      expect(onScreen()).toHaveLength(1);
      expect(onScreen()[0]).toMatchObject({ session: SPAWNED, ...cell, ...(reopened ? { cwd: WORKTREE, opened: true } : { id: stored.id, cwd: "/w" }) });
      expect(storedCells().filter((c) => c.session === SPAWNED)).toHaveLength(1);
      expect(w.findComponent({ name: "LaunchPanel" }).exists()).toBe(false);
      forgetTerminal(stored.id);
      w.unmount();
    });

    it.each([
      { name: "a remote host's, resumed on this machine", ...local, cell: { remoteHost: "lx" } },
      { name: "this machine's, resumed on a remote host", ...remote, cell: {} },
      { name: "one remote host's, resumed on another", ...remote, cell: { remoteHost: "other" } },
    ])("adds a cell when the one here is $name", async ({ event, cell, value }) => {
      storeBehind(cell);
      const { w } = await mountCells();
      await resumeFromPanel(w, event, value);
      expect(storedCells().filter((c) => c.session === SPAWNED)).toHaveLength(2);
      w.unmount();
    });

    // Each terminal of the page takes the keyboard as it mounts, so the one asked for has to be given it.
    it.each<Terminal>(["none", "with its session"])("gives that cell the keyboard, its terminal being: %s", async (terminal) => {
      storeBehind({});
      const layout = JSON.parse(localStorage.getItem("grid_v2") ?? "{}");
      layout.cells.push({ uid: 10, id: idOf(10), session: uuid(110), cwd: "/w" });
      localStorage.setItem("grid_v2", JSON.stringify(layout));
      withTerminal(stored.id, terminal);
      const { w, cells: onScreen } = await mountCells();
      focused.length = 0;
      await resumeFromPanel(w, local.event, local.value);
      expect(onScreen()).toHaveLength(2);
      expect(focused.at(-1)).toBe(cellSlotKey(onScreen()[0]?.id ?? ""));
      forgetTerminal(stored.id);
      w.unmount();
    });

    // Dropping the empty cell before it moves it up to the page before.
    it("shows that cell when the empty cell the panel drops was before it", async () => {
      const others = Array.from({ length: 8 }, (_, i) => ({ session: `before-${i}`, cwd: "/w" }));
      const after = Array.from({ length: 9 }, (_, i) => ({ session: `after-${i}`, cwd: "/w" }));
      const { w, cells: onScreen } = await mountCells();
      const { restoreCell } = await import("../../../src/composables/useNewTerminal");
      expect(onScreen()).toMatchObject([{ session: null }]);
      [...others, { session: SPAWNED, cwd: "/w" }, ...after].forEach((cell) => restoreCell(cell));
      await flushPromises();
      expect(storedCells()[9]).toMatchObject({ session: SPAWNED });
      await resumeFromPanel(w, local.event, local.value);
      expect(storedCells().some((c) => c.session === null)).toBe(false);
      expect(onScreen().some((c) => c.session === SPAWNED && c.opened)).toBe(true);
      w.unmount();
    });

    it("neither shows nor connects that cell while its worktree is being removed", async () => {
      storeBehind({});
      const { w, cells: onScreen } = await mountCells();
      let settle = () => {};
      const removal = whileRemovingWorktree(cellSlotKey(stored.id), () => new Promise<void>((done) => (settle = done)));
      await resumeFromPanel(w, local.event, local.value);
      expect(onScreen().some((c) => c.session === SPAWNED)).toBe(false);
      expect(storedCells().filter((c) => c.session === SPAWNED)).toMatchObject([{ id: stored.id }]);
      settle();
      await removal;
      w.unmount();
    });

    it("shows that cell as it is for one restored from a stored layout", async () => {
      storeBehind({});
      const { w, cells: onScreen } = await mountCells();
      const { restoreCell } = await import("../../../src/composables/useNewTerminal");
      restoreCell({ session: SPAWNED, cwd: WORKTREE });
      await flushPromises();
      expect(onScreen()).toMatchObject([{ id: stored.id, session: SPAWNED, cwd: "/w" }]);
      expect(onScreen()[0]).not.toHaveProperty("opened");
      w.unmount();
    });

    it("enlarges that cell in a grid that has one enlarged", async () => {
      storeBehind({});
      localStorage.setItem("grid_v2", JSON.stringify({ ...JSON.parse(localStorage.getItem("grid_v2") ?? "{}"), expanded: 0 }));
      withTerminal(stored.id, "with its session");
      const { w } = await mountCells();
      focused.length = 0;
      await resumeFromPanel(w, local.event, local.value);
      expect(focused.at(-1)).toBe(cellSlotKey(stored.id));
      expect(paletteTerminals.value?.currentSlotKey()).toBe(cellSlotKey(stored.id));
      forgetTerminal(stored.id);
      w.unmount();
    });
  });

  it("shows the page a sort puts a conversation resumed from the launch panel on", async () => {
    const others = Array.from({ length: 9 }, (_, i) => ({ uid: i, id: idOf(i), session: uuid(100 + i), cwd: "/w" }));
    localStorage.setItem("grid_v2", JSON.stringify({ cells: others, expanded: null, page: 0, sortMode: "auto" }));
    const { w, cells: onScreen } = await mountCells();
    w.findComponent(ToolbarStub).vm.$emit("add-terminal");
    await flushPromises();
    w.findComponent({ name: "LaunchPanel" }).vm.$emit("resume", { id: IDS.blocked, cwd: "/w", agent: "claude" });
    await flushPromises();
    expect(onScreen()[0]).toMatchObject({ session: IDS.blocked, opened: true });
    w.unmount();
  });

  // The placed chat is this machine's (#4157): a remote cell carrying its id is not the one whose
  // Canvas opens.
  it("opens the Canvas of the placed cell, not a remote cell with the same session", async () => {
    localStorage.setItem(
      "grid_v2",
      JSON.stringify({ cells: [{ uid: 0, session: SPAWNED, cwd: "/w", remoteHost: "box" }], expanded: null, page: 0, sortMode: "manual" }),
    );
    const { placeSpawnedChat } = await import("../../../src/composables/useSpawnedChat");
    const opened: number[] = [];
    const CanvasGridStub = {
      name: "TerminalGrid",
      props: ["cells", "expandedUid"],
      template: '<div class="canvas-stub" />',
      setup: (_: unknown, { expose }: { expose: (api: Record<string, unknown>) => void }) => {
        expose({ openCanvasFor: (uid: number) => opened.push(uid) });
        return () => {};
      },
    };
    const w = mountActivated(GridView, {
      global: { stubs: { TerminalGrid: CanvasGridStub, AppToolbar: ToolbarStub, SettingsModal: SkillSettingsStub } },
    });
    await flushPromises();
    placeSpawnedChat({ id: SPAWNED, agent: "claude", draft: false, canvas: true });
    await flushPromises();
    const cells = w.findComponent(CanvasGridStub).props("cells") as Array<{ uid: number; session: string | null; remoteHost?: string }>;
    const local = cells.find((c) => c.session === SPAWNED && c.remoteHost === undefined)?.uid;
    expect(local).toBeDefined();
    expect(opened).toEqual([local]);
    w.unmount();
  });

  it("leaves the grid alone for a spawn that asks for no canvas", async () => {
    // Every other spawn — a skill button, a template card, cron, an issue being started. Taking
    // over the screen to show an empty pane is worse than leaving the grid as the user arranged it.
    //
    // The field is OMITTED here, not set false: `canvas` is opt-in precisely so a caller with no
    // canvas to show says nothing. A required field broke useIssueStart the day it landed.
    const { placeSpawnedChat } = await import("../../../src/composables/useSpawnedChat");
    const opened: number[] = [];
    const CanvasGridStub = {
      name: "TerminalGrid",
      props: ["cells", "expandedUid"],
      template: '<div class="canvas-stub" />',
      setup: (_: unknown, { expose }: { expose: (api: Record<string, unknown>) => void }) => {
        expose({ openCanvasFor: (uid: number) => opened.push(uid) });
        return () => {};
      },
    };
    const w = mountActivated(GridView, {
      global: { stubs: { TerminalGrid: CanvasGridStub, AppToolbar: ToolbarStub, SettingsModal: SkillSettingsStub } },
    });
    await flushPromises();

    placeSpawnedChat({ id: SPAWNED, agent: "claude", draft: false });
    await flushPromises();

    expect(opened).toEqual([]);
    w.unmount();
  });
});

// #1114: the launch form's Shell option sends a launcher with no configured index — the grid has to
// store it as a shell launcher cell. The old handler rebuilt the launcher from `pick.index` alone,
// which would have written `{ index: undefined }` and reconnected the cell as a Claude session.
const ShellLaunchStub = {
  name: "TerminalGrid",
  props: ["cells"],
  emits: ["launch"],
  template: "<button class=\"fire-shell\" @click=\"$emit('launch', cells[0].uid, { launcher: { shell: true, label: 'shell' }, cwd: '/proj' })\" />",
};

describe("GridView launcher picks (#1114)", () => {
  it("turns the cell into a shell launcher cell when the form picks Shell", async () => {
    const w = mount(GridView, {
      global: { stubs: { TerminalGrid: ShellLaunchStub, AppToolbar: ToolbarStub, SettingsModal: SettingsStub } },
    });
    await flushPromises();
    await w.find(".fire-shell").trigger("click");
    type LauncherCell = { launcher?: { shell?: true; index?: number; label: string } | null; cwd: string | null };
    const cells = w.findComponent(ShellLaunchStub).props("cells") as LauncherCell[];
    expect(cells[0].launcher).toEqual({ shell: true, label: "shell" });
    expect(cells[0].cwd).toBe("/proj");
    w.unmount();
  });
});

// A close that reaches GridView with the slot still alive — the terminal-close shortcut, a
// launcher cell's close button — used to drop the cell while the slot kept an open socket: the
// PTY read as attached forever, and the orphaned slot was the ghost a later `cell-<uid>` key
// collision handed to a different cell as its terminal (#1533). TerminalCell's own close button
// tears the slot down FIRST, so for it this cleanup must stay a no-op.
describe("GridView close cleans up the cell's slot (#1533)", () => {
  // Like the real grid it answers requestClose — here "no close of its own", so GridView drops it.
  const CloseGridStub = {
    name: "TerminalGrid",
    props: ["cells"],
    emits: ["close", "focus-cell"],
    setup(_props: unknown, { expose }: { expose: (exposed: Record<string, unknown>) => void }) {
      expose({ requestClose: () => false });
    },
    template: '<div class="close-stub" />',
  };
  beforeEach(() => {
    slots.live.clear();
    slots.terminated.length = 0;
  });

  const mountCloseGrid = async (keymap: unknown = null, expanded: number | null = null, remoteHost?: string) => {
    localStorage.setItem(
      "grid_v2",
      JSON.stringify({
        cells: [0, 1, 2].map((i) => ({ uid: i, id: idOf(i), session: uuid(i), cwd: "/w", ...(remoteHost ? { remoteHost } : {}) })),
        expanded,
        page: 0,
        sortMode: "manual",
      }),
    );
    const w = mount(GridView, {
      global: { stubs: { TerminalGrid: CloseGridStub, AppToolbar: ToolbarStub, SettingsModal: SettingsStub } },
    });
    await flushPromises();
    setActiveKeymap(keymap);
    return w;
  };
  const terminatePosts = () =>
    (globalThis.fetch as ReturnType<typeof vi.fn>).mock.calls
      .filter(([u, init]) => String(u).includes("/terminate") && (init as RequestInit)?.method === "POST")
      .map(([u, init]) => `${String(u)} ${String((init as RequestInit).body)}`);

  it("terminates the slot and reaps the session when a live-slot cell closes", async () => {
    slots.live.add(slotOf(1));
    const w = await mountCloseGrid();
    w.findComponent(CloseGridStub).vm.$emit("close", 1);
    await flushPromises();
    expect(slots.terminated).toEqual([slotOf(1)]);
    expect(terminatePosts()).toEqual([`/api/session/${uuid(1)}/terminate {"closing":true}`]);
    w.unmount();
  });

  it("tells the other host when the cell shows a session of its", async () => {
    slots.live.add(slotOf(1));
    const w = await mountCloseGrid(null, null, "box");
    w.findComponent(CloseGridStub).vm.$emit("close", 1);
    await flushPromises();
    const [post] = terminatePosts();
    expect(post).toContain("box");
    expect(post).toContain(`${uuid(1)}/terminate {"closing":true}`);
    w.unmount();
  });

  // #2800. Both ways a close reaches here record it, so an accidental one can be reopened.
  it("records the closed cell for the palette's recently closed list", async () => {
    slots.live.add(slotOf(1));
    const w = await mountCloseGrid();
    w.findComponent(CloseGridStub).vm.$emit("close", 1);
    w.findComponent(CloseGridStub).vm.$emit("close", 2);
    await flushPromises();
    const stored: unknown = JSON.parse(localStorage.getItem("mt-recently-closed") ?? "[]");
    expect(stored).toMatchObject([
      { kind: "session", session: uuid(2), cwd: "/w" },
      { kind: "session", session: uuid(1), cwd: "/w" },
    ]);
    w.unmount();
  });

  it("does nothing extra when the cell already tore itself down", async () => {
    const w = await mountCloseGrid(); // no slot registered as live — teardown() already released it
    w.findComponent(CloseGridStub).vm.$emit("close", 1);
    await flushPromises();
    expect(slots.terminated).toEqual([]);
    expect(terminatePosts()).toEqual([]);
    w.unmount();
  });

  // Zoomed, because the shortcut acts on the zoomed cell — un-zoomed there is no "current
  // terminal" and it deliberately does nothing (gridShortcut.ts).
  it("the terminal-close shortcut goes through the same cleanup", async () => {
    slots.live.add(slotOf(2));
    const w = await mountCloseGrid({ "terminal-close": "F10" }, 2);
    await press("F10");
    expect(slots.terminated).toEqual([slotOf(2)]);
    expect(terminatePosts()).toEqual([`/api/session/${uuid(2)}/terminate {"closing":true}`]);
    w.unmount();
  });

  // A session cell closes through its own close(), which asks keep/remove for a worktree; the
  // shortcut hands it there and does not also drop the cell itself.
  it("the terminal-close shortcut lets the cell close itself when the grid can", async () => {
    const requested: number[] = [];
    const ClosingGridStub = {
      ...CloseGridStub,
      setup(_props: unknown, { expose }: { expose: (exposed: Record<string, unknown>) => void }) {
        expose({
          requestClose: (uid: number) => {
            requested.push(uid);
            return true;
          },
        });
      },
    };
    slots.live.add(slotOf(2));
    localStorage.setItem(
      "grid_v2",
      JSON.stringify({ cells: [0, 1, 2].map((i) => ({ uid: i, id: idOf(i), session: uuid(i), cwd: "/w" })), expanded: 2, page: 0, sortMode: "manual" }),
    );
    const w = mount(GridView, { global: { stubs: { TerminalGrid: ClosingGridStub, AppToolbar: ToolbarStub, SettingsModal: SettingsStub } } });
    await flushPromises();
    setActiveKeymap({ "terminal-close": "F10" });
    await press("F10");
    expect(requested).toEqual([2]);
    expect(slots.terminated).toEqual([]);
    w.unmount();
  });
});

// The roster's prompt and reply lines come from GET /api/session/:id, and that route reads a
// session's own words from the log of the agent it is TOLD about (#2121). This fetch told it
// nothing, so a codex cell was answered from claude's transcript — where a codex session has no
// file — and both lines were blank while the claude cell beside it was filled.
describe("GridView roster metadata fetch (#2121)", () => {
  const CLAUDE_CELL = "cccccccc-cccc-cccc-cccc-cccccccccccc";
  const CODEX_CELL = "dddddddd-dddd-dddd-dddd-dddddddddddd";

  const metaRequests = () =>
    (globalThis.fetch as ReturnType<typeof vi.fn>).mock.calls.map(([u]) => String(u)).filter((u) => /\/api\/session\/[0-9a-f-]+\?/.test(u));

  const agentAskedFor = (session: string): string | null => {
    const url = metaRequests().find((u) => u.includes(session));
    return url === undefined ? null : new URL(url, "http://localhost").searchParams.get("agent");
  };

  it("names each cell's agent, so the route reads that agent's log", async () => {
    localStorage.setItem(
      "grid_v2",
      JSON.stringify({
        // The claude cell carries NO agent key — the default is stored as its absence — which is the
        // case a query param built straight from the field would have sent as `undefined`.
        cells: [
          { uid: 30, session: CLAUDE_CELL, cwd: "/w" },
          { uid: 31, session: CODEX_CELL, cwd: "/w", agent: "codex" },
        ],
        expanded: 30,
        page: 0,
        sortMode: "manual",
      }),
    );
    const w = mount(GridView, {
      global: { stubs: { TerminalGrid: OrderStub, AppToolbar: ToolbarStub, SettingsModal: SettingsStub } },
    });
    await flushPromises();
    expect(agentAskedFor(CODEX_CELL)).toBe("codex");
    expect(agentAskedFor(CLAUDE_CELL)).toBe("claude");
    // The directory still travels with it: it is what locates claude's transcript and partitions
    // grok's store, and a rewritten query string is exactly where it would be dropped.
    expect(metaRequests().every((u) => new URL(u, "http://localhost").searchParams.get("cwd") === "/w")).toBe(true);
    w.unmount();
  });

  // #2458. The palette can switch the view from another screen; the roster is not on screen there,
  // so switching back to it must not start polling for it.
  it("does not poll the roster when the view is switched from another screen", async () => {
    localStorage.setItem("grid_v2", JSON.stringify({ cells: [{ uid: 30, session: CLAUDE_CELL, cwd: "/w" }], expanded: 30, page: 0, sortMode: "manual" }));
    const w = mount(GridView, { global: { stubs: { TerminalGrid: OrderStub, AppToolbar: ToolbarStub, SettingsModal: SettingsStub } } });
    await flushPromises();
    await router.push("/wiki");
    await flushPromises();
    (globalThis.fetch as ReturnType<typeof vi.fn>).mockClear();
    paletteGridView.value?.toggleListMode();
    paletteGridView.value?.toggleListMode();
    await flushPromises();
    expect(metaRequests()).toEqual([]);
    await router.push("/terminals");
    w.unmount();
  });
});

// #3506. With nothing enlarged the grid watches every cell's session for a drawing, on this machine's
// channel; a remote cell's session is on its host, and that channel would name another.
describe("GridView's drawing watch", () => {
  it("joins this machine's session channel for a local cell, and the relay's for a remote one", async () => {
    pubsub.reset();
    localStorage.setItem(
      "grid_v2",
      JSON.stringify({
        cells: [
          { uid: 10, session: IDS.idleA, cwd: "/w" },
          { uid: 11, session: IDS.idleB, cwd: "/srv/p", remoteHost: "lx" },
        ],
        expanded: null,
        page: 0,
      }),
    );
    const w = mount(GridView, { global: { stubs: { TerminalGrid: OrderStub, AppToolbar: ToolbarStub, SettingsModal: SettingsStub } } });
    await flushPromises();
    expect(
      w
        .findComponent(OrderStub)
        .props("cells")
        .map((c: { remoteHost?: string }) => c.remoteHost ?? null),
    ).toEqual([null, "lx"]);
    const channels = [...pubsub.handlers.keys()];
    expect(channels).toContain(`session:${IDS.idleA}`);
    expect(channels.filter((channel) => channel.includes(IDS.idleB))).toEqual([`remote:lx:session:${IDS.idleB}`]);
    w.unmount();
  });
});

// #4073. The server's cell-close push. A cell whose terminal never connected has no socket for the
// exit frame, and connecting it later would resume the session. A connected cell is left to its frame.
describe("GridView — the server's cell-close push", () => {
  const CELL_A = "aaaaaaaa-0000-4000-8000-000000000001";
  const CELL_B = "bbbbbbbb-0000-4000-8000-000000000002";
  const S = "5e55105e-0000-4000-8000-000000000001";
  const OTHER = "07e40000-0000-4000-8000-000000000002";
  const cellsOf = (a: string, b: string) => [
    { uid: 10, id: CELL_A, session: a, cwd: "/w" },
    { uid: 11, id: CELL_B, session: b, cwd: "/w" },
  ];
  const mountWith = async (cells: unknown[]) => {
    localStorage.setItem("grid_v2", JSON.stringify({ cells, expanded: null, page: 0, sortMode: "manual" }));
    const w = mount(GridView, { global: { stubs: { TerminalGrid: OrderStub, AppToolbar: ToolbarStub, SettingsModal: SettingsStub } } });
    await flushPromises();
    return w;
  };
  // What the grid saved: every cell, not only the page on screen.
  const savedCells = (): unknown[] => {
    const saved: unknown = JSON.parse(localStorage.getItem("grid_v2") ?? "{}");
    return isRecord(saved) && Array.isArray(saved.cells) ? saved.cells : [];
  };
  const savedSessions = (): unknown[] => savedCells().map((cell) => (isRecord(cell) ? cell.session : null));
  const close = async (event: unknown) => {
    pubsub.push("cell-close", event);
    await flushPromises();
  };
  let realFetch: typeof fetch;
  let fetchSpy: ReturnType<typeof vi.fn<typeof fetch>>;

  beforeEach(() => {
    realFetch = globalThis.fetch;
    slots.live.clear();
    slots.terminated.length = 0;
    slots.released.length = 0;
    focusSuppressed.length = 0;
    fetchSpy = vi.fn<typeof fetch>(async (url, init) => {
      if (String(url).includes("/api/sessions/unplaced")) return new Response(JSON.stringify({ sessions: [] }), { status: 200 });
      if (String(url).includes("/terminate")) return new Response("{}", { status: 200 });
      return realFetch(url, init);
    });
    globalThis.fetch = fetchSpy;
  });
  afterEach(() => {
    globalThis.fetch = realFetch;
    slots.live.clear();
  });
  const terminateCalls = (): number => fetchSpy.mock.calls.filter(([url]) => String(url).includes("/terminate")).length;

  // A tiled page holds nine; the cell this is for is the one past it, which never mounted.
  const tenEndingWith = (last: string) =>
    Array.from({ length: 10 }, (_, i) => ({
      uid: i,
      id: i === 9 ? CELL_A : `c${i}`,
      session: i === 9 ? last : `${String(i).repeat(8)}-cccc-cccc-cccc-cccccccccccc`,
      cwd: "/w",
    }));

  // Another tab opened it again in a cell of its own, which this tab's save must not take away (#4216).
  it.each([
    { told: "by the notice", tell: () => close({ sessionId: S }) },
    { told: "by the answer to its slot", tell: async () => (announceClosedSlot(cellSlotKey(CELL_A)), await flushPromises()) },
  ])("leaves the cell another tab opened the closed session in, told $told", async ({ tell }) => {
    const w = await mountWith(tenEndingWith(S));
    const elsewhere = tenEndingWith(S).map((cell) => (cell.session === S ? { ...cell, id: CELL_B, openedAt: 1 } : cell));
    localStorage.setItem("grid_v2", JSON.stringify({ cells: elsewhere, expanded: null, page: 0, sortMode: "manual" }));
    await tell();
    expect(localStorage.getItem("grid_v2")).toContain(CELL_B);
    expect(localStorage.getItem("grid_v2")).not.toContain(CELL_A);
    expect(savedSessions().filter((session) => session === S)).toHaveLength(1);
    w.unmount();
  });

  it("drops a cell on a page after the one on screen, and only that one, without a terminate", async () => {
    const w = await mountWith(tenEndingWith(S));
    expect(savedSessions()).toContain(S);
    await close({ sessionId: S });
    expect(savedSessions()).not.toContain(S);
    expect(savedSessions()).toHaveLength(9);
    expect(slots.terminated).toEqual([]);
    expect(terminateCalls()).toBe(0);
    w.unmount();
  });

  // On screen it mounts and keeps the exit-frame handling it had on main.
  it("leaves a cell on the page on screen, then and after the screen changes", async () => {
    slots.live.add(cellSlotKey(CELL_A));
    const w = await mountWith(cellsOf(S, OTHER));
    await close({ sessionId: S });
    expect(savedSessions()).toEqual([S, OTHER]);
    const { placeSpawnedChat } = await import("../../../src/composables/useSpawnedChat");
    placeSpawnedChat({ id: "3a3a3a3a-0000-4000-8000-000000000003", agent: "claude", draft: false });
    await flushPromises();
    expect(savedSessions()).toContain(S);
    // Its terminal is on screen and hears its own frame: nothing releases it.
    expect(slots.released).toEqual([]);
    w.unmount();
  });

  const showPage = async (w: VueWrapper, page: number) => {
    await w.findAll("nav button")[page]?.trigger("click");
    await flushPromises();
  };
  const shownSessions = (w: VueWrapper): unknown[] =>
    w
      .findComponent(OrderStub)
      .props("cells")
      .map((c: { session: unknown }) => c.session);

  // Removing a cell on an earlier page would shift every tile after it, unmounting one that is shown.
  // So it stays, and goes as its page is shown, before it mounts and resumes the session (#4086).
  it("keeps a cell on a page before the one on screen, and drops it as its page is shown", async () => {
    const ten = Array.from({ length: 10 }, (_, i) => ({ uid: i, session: i === 0 ? S : `${String(i).repeat(8)}-cccc-cccc-cccc-cccccccccccc`, cwd: "/w" }));
    localStorage.setItem("grid_v2", JSON.stringify({ cells: ten, expanded: null, page: 1, sortMode: "manual" }));
    const w = mount(GridView, { global: { stubs: { TerminalGrid: OrderStub, AppToolbar: ToolbarStub, SettingsModal: SettingsStub } } });
    await flushPromises();
    await close({ sessionId: S });
    expect(savedSessions()).toContain(S);
    expect(savedSessions()).toHaveLength(10);
    await showPage(w, 0);
    expect(savedSessions()).not.toContain(S);
    expect(shownSessions(w)).not.toContain(S);
    expect(terminateCalls()).toBe(0);
    expect(slots.terminated).toEqual([]);
    // The tile that moves up into the gap came with the drop, not the page turn: it does not take the keyboard.
    expect(focusSuppressed).toEqual([9]);
    w.unmount();
  });

  // A link to that cell names one that is going: the grid stays where it is and says nothing was opened (#4123).
  it("does not count a cell marked to go as a link's match", async () => {
    const ten = Array.from({ length: 10 }, (_, i) => ({ uid: i, session: i === 0 ? S : `${String(i).repeat(8)}-cccc-cccc-cccc-cccccccccccc`, cwd: "/w" }));
    localStorage.setItem("grid_v2", JSON.stringify({ cells: ten, expanded: null, page: 1, sortMode: "manual" }));
    const w = mount(GridView, { global: { stubs: { TerminalGrid: OrderStub, AppToolbar: ToolbarStub, SettingsModal: SettingsStub } } });
    await flushPromises();
    await close({ sessionId: S });
    const shownBefore = shownSessions(w);
    await router.push(`/terminals?session=${S}`);
    await flushPromises();
    expect(gridDeepLinkMissed.value).toBe(true);
    expect(shownSessions(w)).toEqual(shownBefore);
    expect(savedSessions()).toContain(S);
    w.unmount();
    gridDeepLinkMissed.value = false;
  });

  // Mounted, the cell would connect and the server would resume the session, so it never renders.
  it("drops a marked cell before the grid renders it", async () => {
    const rendered: unknown[][] = [];
    const RecordingStub = {
      name: "TerminalGrid",
      props: ["cells", "listRows", "expandedUid", "reorderable"],
      render(this: { cells: { session: unknown }[] }) {
        rendered.push(this.cells.map((c) => c.session));
        return h("div");
      },
    };
    slots.live.add(cellSlotKey(CELL_A));
    localStorage.setItem("grid_v2", JSON.stringify({ cells: tenEndingWith(S), expanded: null, page: 0, sortMode: "manual" }));
    const w = mount(GridView, { global: { stubs: { TerminalGrid: RecordingStub, AppToolbar: ToolbarStub, SettingsModal: SettingsStub } } });
    await flushPromises();
    await close({ sessionId: S });
    await showPage(w, 1);
    expect(savedSessions()).not.toContain(S);
    expect(rendered.flat()).not.toContain(S);
    w.unmount();
  });

  // Paged away, a connected cell has no view to hear its exit frame (#4086): kept, then dropped as shown.
  it("keeps a connected cell paged away, and drops it as its page is shown, without a terminate", async () => {
    slots.live.add(cellSlotKey(CELL_A));
    const w = await mountWith(tenEndingWith(S));
    await close({ sessionId: S });
    expect(savedSessions()).toContain(S);
    // Its slot saw the exit with no view; it goes now, so the ended terminal is not shown again.
    expect(slots.released).toEqual([cellSlotKey(CELL_A)]);
    await showPage(w, 1);
    expect(savedSessions()).not.toContain(S);
    expect(slots.terminated).toEqual([]);
    expect(terminateCalls()).toBe(0);
    w.unmount();
  });

  // A session placed again is live: the cell kept for it stays when it is shown.
  it("keeps a marked cell whose session is placed again", async () => {
    slots.live.add(cellSlotKey(CELL_A));
    const w = await mountWith(tenEndingWith(S));
    await close({ sessionId: S });
    const { placeSpawnedChat } = await import("../../../src/composables/useSpawnedChat");
    placeSpawnedChat({ id: S, agent: "claude", draft: false });
    await flushPromises();
    await showPage(w, 1);
    expect(savedSessions()).toContain(S);
    w.unmount();
  });

  // #4216. The page that heard nothing: reloaded after the close, or sorted on screen ahead of the notice.
  // The cell connects, and the server says its session is closed.
  it.each(["manual", "auto"])("drops a cell on screen whose slot the server answers for, in the %s order, without a terminate", async (sortMode) => {
    localStorage.setItem("grid_v2", JSON.stringify({ cells: cellsOf(S, OTHER), expanded: null, page: 0, sortMode }));
    const w = mount(GridView, { global: { stubs: { TerminalGrid: OrderStub, AppToolbar: ToolbarStub, SettingsModal: SettingsStub } } });
    await flushPromises();
    expect(shownSessions(w)).toContain(S);
    announceClosedSlot(cellSlotKey(CELL_A));
    await flushPromises();
    expect(savedSessions()).toEqual([OTHER]);
    expect(slots.released).toEqual([cellSlotKey(CELL_A)]);
    expect(slots.terminated).toEqual([]);
    expect(terminateCalls()).toBe(0);
    w.unmount();
  });

  it("keeps the keyboard where it is when that drop brings another cell on screen", async () => {
    const cells = tenEndingWith(OTHER).map((cell, i) => (i === 0 ? { ...cell, id: CELL_B, session: S } : cell));
    const w = await mountWith(cells);
    announceClosedSlot(cellSlotKey(CELL_B));
    await flushPromises();
    expect(savedSessions()).not.toContain(S);
    expect(focusSuppressed).toEqual([9]);
    w.unmount();
  });

  // The slot of a cell on an earlier page answers too: taking the cell at once would move every shown tile.
  it("keeps the shown tiles in place when the cell is on an earlier page, and leaves it to be told again when that is shown", async () => {
    const cells = tenEndingWith(OTHER).map((cell, i) => (i === 0 ? { ...cell, id: CELL_B, session: S } : cell));
    localStorage.setItem("grid_v2", JSON.stringify({ cells, expanded: null, page: 1, sortMode: "manual" }));
    const w = mount(GridView, { global: { stubs: { TerminalGrid: OrderStub, AppToolbar: ToolbarStub, SettingsModal: SettingsStub } } });
    await flushPromises();
    announceClosedSlot(cellSlotKey(CELL_B));
    await flushPromises();
    expect(shownSessions(w)).toEqual([OTHER]);
    expect(savedSessions()).toContain(S);
    expect(slots.released).toEqual([cellSlotKey(CELL_B)]);
    // Another tab can have placed it by then, which is no opening: running, it is answered with its session, and stays.
    const elsewhere = savedCells().map((cell) => (isRecord(cell) && cell.session === S ? { ...cell, id: CELL_A } : cell));
    localStorage.setItem("grid_v2", JSON.stringify({ cells: elsewhere, expanded: null, page: 1, sortMode: "manual" }));
    await showPage(w, 0);
    expect(savedSessions()).toContain(S);
    announceClosedSlot(cellSlotKey(CELL_B));
    await flushPromises();
    expect(savedSessions()).not.toContain(S);
    expect(terminateCalls()).toBe(0);
    w.unmount();
  });

  // Each comes on its own, and none is something done in this tab: a save of its whole grid could put old values over what another tab changed.
  it("changes only the answered cells in the layout, over a session another tab has opened again", async () => {
    const RELAUNCHED = "7b7b7b7b-0000-4000-8000-000000000007";
    const THEIRS = "00000000-0000-4000-8000-0000000000ff";
    const cells = tenEndingWith(S).map((cell, i) => (i === 8 ? { ...cell, id: CELL_B } : cell));
    const w = await mountWith(cells);
    const elsewhere = cells.map((cell) => (cell.session === S ? { ...cell, id: THEIRS, openedAt: 1 } : cell));
    localStorage.setItem("grid_v2", JSON.stringify({ cells: elsewhere, expanded: null, page: 0, sortMode: "manual" }));
    announceSlotSession(cellSlotKey(CELL_B), RELAUNCHED, null);
    await flushPromises();
    expect(savedSessions()).toEqual([...cells.slice(0, 8).map(({ session }) => session), RELAUNCHED, S]);
    announceClosedSlot(cellSlotKey(CELL_A));
    await flushPromises();
    expect(savedCells()).toContainEqual(expect.objectContaining({ id: THEIRS, session: S }));
    // Every terminal that comes on screen says what its cell already has.
    const before = localStorage.getItem("grid_v2");
    w.findComponent({ name: "TerminalGrid" }).vm.$emit("session", 0, cells[0]?.session);
    w.findComponent({ name: "TerminalGrid" }).vm.$emit("cwd", 0, "/w");
    await flushPromises();
    expect(localStorage.getItem("grid_v2")).toBe(before);
    await w.findComponent({ name: "TerminalGrid" }).vm.$emit("cwd", 0, "/moved");
    await flushPromises();
    expect(savedCells()).toContainEqual(expect.objectContaining({ session: cells[0]?.session, cwd: "/moved" }));
    expect(savedCells()).toContainEqual(expect.objectContaining({ id: THEIRS, session: S }));
    w.unmount();
  });

  it("still saves what was done in this tab in the same turn", async () => {
    const w = await mountWith(tenEndingWith(S));
    w.findComponent({ name: "TerminalGrid" }).vm.$emit("cwd", 0, "/moved");
    announceClosedSlot(cellSlotKey(CELL_A));
    await flushPromises();
    expect(savedSessions()).not.toContain(S);
    expect(savedCells()[0]).toMatchObject({ cwd: "/moved" });
    w.unmount();
  });

  it("saves nothing when the server names the session a cell already has", async () => {
    const w = await mountWith(tenEndingWith(S));
    const theirs = JSON.stringify({ cells: [], expanded: null, page: 0, sortMode: "manual" });
    localStorage.setItem("grid_v2", theirs);
    announceSlotSession(cellSlotKey(CELL_A), S, null);
    await flushPromises();
    expect(localStorage.getItem("grid_v2")).toBe(theirs);
    w.unmount();
  });

  // A shell relaunched and paged away before the server named its new session (#4216).
  it("stores the session the server names for a slot no view hears, and closes the cell by that one", async () => {
    const w = await mountWith(tenEndingWith(OTHER));
    const now = Date.now() + 5000;
    const clock = vi.spyOn(Date, "now").mockReturnValue(now);
    announceSlotSession(cellSlotKey(CELL_A), S, null);
    clock.mockRestore();
    announceSlotSession("ephemeral-1", S, null);
    await flushPromises();
    expect(savedSessions().filter((session) => session === S)).toHaveLength(1);
    expect(savedSessions()).not.toContain(OTHER);
    const opened = expect.objectContaining({ session: S, openedAt: now });
    expect(savedCells()).toContainEqual(opened);
    await close({ sessionId: S });
    expect(savedSessions()).toHaveLength(9);
    expect(savedSessions()).not.toContain(S);
    w.unmount();
  });

  it("drops it at once from a page after the one on screen", async () => {
    const w = await mountWith(tenEndingWith(S));
    announceClosedSlot(cellSlotKey(CELL_A));
    await flushPromises();
    expect(savedSessions()).not.toContain(S);
    w.unmount();
  });

  it("drops nothing for a slot no cell has, and hears nothing once it is gone", async () => {
    const w = await mountWith(cellsOf(S, OTHER));
    announceClosedSlot("ephemeral-1");
    await flushPromises();
    expect(savedSessions()).toEqual([S, OTHER]);
    expect(slots.released).toEqual([]);
    w.unmount();
    announceClosedSlot(cellSlotKey(CELL_A));
    await flushPromises();
    expect(slots.released).toEqual([]);
  });

  it("clears the focus hold of a cell that never mounted", async () => {
    const w = await mountWith(tenEndingWith(S));
    // A worker added unrevealed and closed before it ever mounted never reached the attach that consumes it.
    holdFocusOnNextAttach(cellSlotKey(CELL_A));
    await close({ sessionId: S });
    expect(takeAttachFocusHold(cellSlotKey(CELL_A))).toBe(false);
    w.unmount();
  });

  it.each([{ id: S }, { sessionId: 1 }, null, "x"])("ignores a malformed push %j", async (event) => {
    const w = await mountWith(tenEndingWith(S));
    await close(event);
    expect(savedSessions()).toContain(S);
    await close({ sessionId: S });
    expect(savedSessions()).not.toContain(S);
    w.unmount();
  });

  // A sorted order reads live status and directory priorities, which a removal can change, so a
  // tile on screen could move; only the stored order is left alone by a removal after the screen.
  it("drops nothing while the grid is sorted, until the cell is shown", async () => {
    localStorage.setItem("grid_v2", JSON.stringify({ cells: tenEndingWith(S), expanded: null, page: 0, sortMode: "auto" }));
    const w = mount(GridView, { global: { stubs: { TerminalGrid: OrderStub, AppToolbar: ToolbarStub, SettingsModal: SettingsStub } } });
    await flushPromises();
    await close({ sessionId: S });
    expect(savedSessions()).toContain(S);
    await showPage(w, 1);
    expect(savedSessions()).not.toContain(S);
    expect(terminateCalls()).toBe(0);
    expect(slots.terminated).toEqual([]);
    w.unmount();
  });
});

// Off the chat, the strip is not kept alive: its watchers stop, and coming back starts it again with
// no rows from before (a document removed meanwhile is not offered).
describe("GridView and the office's document tabs", () => {
  it("mounts the strip only on the office's chat", async () => {
    const TabsStub = { name: "OfficeDocumentTabs", template: '<div class="office-tabs-stub" />' };
    await router.push("/office");
    const w = mount(GridView, { global: { stubs: { TerminalGrid: true, AppToolbar: ToolbarStub, OfficeDocumentTabs: TabsStub } } });
    await flushPromises();
    expect(w.find(".office-tabs-stub").exists()).toBe(true);
    await router.push("/office/documents");
    await flushPromises();
    expect(w.find(".office-tabs-stub").exists()).toBe(false);
    await router.push("/terminals");
    await flushPromises();
    expect(w.find(".office-tabs-stub").exists()).toBe(false);
    w.unmount();
  });
});

// A detail request outlives the cell that sent it. When the cell leaves the roster and the same
// session comes back, an answer to a request sent BEFORE it left must not be taken as the newest.
describe("GridView roster detail requests across a cell leaving and coming back", () => {
  const OTHER = "dddddddd-dddd-dddd-dddd-dddddddddddd";
  const RelaunchStub = {
    name: "TerminalGrid",
    props: ["cells", "listRows"],
    emits: ["session", "cwd"],
    template: '<div class="relaunch-stub" />',
  };
  const heldDetails = (): ((body: Record<string, string>) => void)[] => {
    const pending: ((body: Record<string, string>) => void)[] = [];
    const realFetch = globalThis.fetch;
    globalThis.fetch = vi.fn(async (url: FetchUrl, init?: RequestInit) => {
      const path = String(url);
      if (path.startsWith(`/api/session/${IDS.idleA}?`)) return heldAnswer(pending);
      if (path.startsWith(`/api/session/${OTHER}?`)) return detailAnswer({});
      return realFetch(url, init);
    }) as typeof fetch;
    return pending;
  };
  const rowSummary = (grid: PairGrid): string | null | undefined => (grid.props("listRows") as Array<{ summary: string | null }>)[0]?.summary;

  it("drops an answer to a request sent before the cell left", async () => {
    localStorage.setItem("grid_v2", JSON.stringify({ cells: [{ uid: 0, session: IDS.idleA, cwd: "/w" }] }));
    const pending = heldDetails();
    const w = mountActivated(GridView, { global: { stubs: { TerminalGrid: RelaunchStub, AppToolbar: ToolbarStub, SettingsModal: SkillSettingsStub } } });
    await flushPromises();
    const grid = () => w.findComponent(RelaunchStub);
    pending[0]({ aiTitle: "first" });
    await flushPromises();
    grid().vm.$emit("cwd", 0, "/w2"); // asks again; this answer is held
    await flushPromises();
    grid().vm.$emit("session", 0, OTHER); // the session leaves the roster
    await flushPromises();
    grid().vm.$emit("session", 0, IDS.idleA); // and comes back
    await flushPromises();
    grid().vm.$emit("cwd", 0, "/w3");
    await flushPromises();
    expect(pending).toHaveLength(4);
    pending[3]({ aiTitle: "fresh" });
    await flushPromises();
    pending[1]({ aiTitle: "from before it left" });
    await flushPromises();
    expect(rowSummary(grid())).toBe("fresh");
    w.unmount();
  });

  // An answer that lands while the session is away must not be kept for when it comes back.
  it("drops an answer that lands while the session is away", async () => {
    localStorage.setItem("grid_v2", JSON.stringify({ cells: [{ uid: 0, session: IDS.idleA, cwd: "/w" }] }));
    const pending = heldDetails();
    const w = mountActivated(GridView, { global: { stubs: { TerminalGrid: RelaunchStub, AppToolbar: ToolbarStub, SettingsModal: SkillSettingsStub } } });
    await flushPromises();
    const grid = () => w.findComponent(RelaunchStub);
    grid().vm.$emit("session", 0, OTHER);
    await flushPromises();
    pending[0]({ aiTitle: "while away" });
    await flushPromises();
    grid().vm.$emit("session", 0, IDS.idleA);
    await flushPromises();
    expect(pending).toHaveLength(2);
    pending[1]({});
    await flushPromises();
    expect(rowSummary(grid())).toBeNull();
    w.unmount();
  });

  // The PR phase is this machine's directory's. A remote cell at the same path neither keeps a
  // departed local directory's request alive nor shows its answer.
  it("drops a phase answer that lands while no local cell is in the directory", async () => {
    localStorage.setItem(
      "grid_v2",
      JSON.stringify({
        cells: [
          { uid: 0, session: IDS.idleA, cwd: "/w" },
          { uid: 1, session: IDS.idleB, cwd: "/w", remoteHost: "box" },
        ],
        expanded: 0,
      }),
    );
    const phases: ((phase: string) => void)[] = [];
    const realFetch = globalThis.fetch;
    globalThis.fetch = vi.fn(async (url: FetchUrl, init?: RequestInit) => {
      const path = String(url);
      if (path.startsWith("/api/pr-phase?cwd=%2Fw"))
        return new Promise<Response>((resolve) => phases.push((phase) => resolve({ ok: true, json: async () => ({ phase }) } as Response)));
      if (path.startsWith("/api/pr-phase") || path.startsWith("/api/session/") || path.startsWith("/api/remote-hosts/")) return detailAnswer({});
      return realFetch(url, init);
    }) as typeof fetch;
    const w = mountActivated(GridView, { global: { stubs: { TerminalGrid: RelaunchStub, AppToolbar: ToolbarStub, SettingsModal: SkillSettingsStub } } });
    await flushPromises();
    const grid = () => w.findComponent(RelaunchStub);
    const phaseOf = (uid: number) => (grid().props("listRows") as Array<{ uid: number; phase: string }>).find((row) => row.uid === uid)?.phase;
    expect(phases).toHaveLength(1);
    grid().vm.$emit("cwd", 0, "/v");
    await flushPromises();
    phases[0]("ready");
    await flushPromises();
    expect(phaseOf(1)).toBe("none");
    grid().vm.$emit("cwd", 0, "/w");
    await flushPromises();
    expect(phaseOf(0)).toBe("none");
    w.unmount();
  });

  // The stove above the roster groups the rows by it (#4387).
  it("gives each row the project of its directory, asking this machine about its own directories only", async () => {
    localStorage.setItem(
      "grid_v2",
      JSON.stringify({
        cells: [
          { uid: 0, session: IDS.idleA, cwd: "/w" },
          { uid: 1, session: IDS.idleB, cwd: "/w", remoteHost: "box" },
        ],
        expanded: 0,
      }),
    );
    const asked: string[] = [];
    const realFetch = globalThis.fetch;
    globalThis.fetch = vi.fn(async (url: FetchUrl, init?: RequestInit) => {
      const path = String(url);
      if (!path.startsWith("/api/dir-project")) return realFetch(url, init);
      asked.push(path);
      return detailAnswer({ key: "acme/app", name: "Acme/App" });
    }) as typeof fetch;
    const w = mountActivated(GridView, { global: { stubs: { TerminalGrid: RelaunchStub, AppToolbar: ToolbarStub, SettingsModal: SkillSettingsStub } } });
    await flushPromises();
    const rows = w.findComponent(RelaunchStub).props("listRows") as Array<{ project: unknown }>;
    expect(rows.map((row) => row.project)).toEqual([
      { key: "acme/app", name: "Acme/App" },
      { key: "box:/w", name: "box:/w" },
    ]);
    expect(asked).toEqual(["/api/dir-project?cwd=%2Fw"]);
    w.unmount();
  });

  // A settings edit announced for a directory no local cell is in fetches nothing: its colour would
  // be cached for no cell, with nothing left to retire it.
  it("fetches the colours of an edited directory only while a local cell is in it", async () => {
    localStorage.setItem(
      "grid_v2",
      JSON.stringify({
        cells: [
          { uid: 0, session: IDS.idleA, cwd: "/w" },
          { uid: 1, session: IDS.idleB, cwd: "/far", remoteHost: "box" },
        ],
      }),
    );
    const asked: string[] = [];
    let edited = false;
    const realFetch = globalThis.fetch;
    globalThis.fetch = vi.fn(async (url: FetchUrl, init?: RequestInit) => {
      const path = String(url);
      if (path.includes("/api/dir-config")) {
        asked.push(path);
        return detailAnswer(edited ? { headerColor: "#123456" } : {});
      }
      return realFetch(url, init);
    }) as typeof fetch;
    const w = mountActivated(GridView, { global: { stubs: { TerminalGrid: RelaunchStub, AppToolbar: ToolbarStub, SettingsModal: SkillSettingsStub } } });
    await flushPromises();
    asked.length = 0;
    edited = true;
    ["/gone", "/far", "/w"].forEach((cwd) => pubsub.handlers.get("dir-config")?.forEach((cb) => cb({ cwd })));
    await flushPromises();
    expect([...new Set(asked.map((path) => new URLSearchParams(path.slice(path.indexOf("?") + 1)).get("cwd")))]).toEqual(["/w"]);
    const colourOf = (uid: number) =>
      (w.findComponent(RelaunchStub).props("listRows") as Array<{ uid: number; headerColor: string | null }>).find((row) => row.uid === uid)?.headerColor;
    expect(colourOf(0)).toBe("#123456");
    w.unmount();
  });
});
