// A terminal opened from the grid is on the page the grid turns to, and has the keyboard, in any order of the tiles (#4312).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent, h, onMounted, ref } from "vue";
import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import { router } from "../../../src/router";
import { MAX_TERMINALS, PAGE_SIZE, type Cell } from "../../../src/components/gridTabs";
import { cellSlotKey } from "../../../src/components/cellSlotKey";
import { attachMayTakeFocus } from "../../../src/composables/sortEntrantFocus";
import { fetchDirConfig } from "../../../src/composables/useDirConfig";
import { placeSpawnedChat } from "../../../src/composables/useSpawnedChat";
import LaunchPanel from "../../../src/components/LaunchPanel.vue";
import { onScreenNow } from "../../../src/composables/onScreen";

vi.mock("../../../src/composables/usePubSub", () => {
  const nothing = () => () => undefined;
  return { usePubSub: () => ({ subscribe: nothing, onReconnect: nothing, onConnect: nothing }) };
});
vi.mock("../../../src/composables/useTerminalConnections", async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  focus: (key: string) => document.querySelector<HTMLElement>(`[data-slot="${key}"]`)?.focus(),
}));

const COUNT = PAGE_SIZE * 2;
const NEW = COUNT;
const SCRIPT = { source: "script", index: 0, label: "dev", cwd: "/w" };
const uuid = (n: number, digit: string): string =>
  `${digit.repeat(8)}-${digit.repeat(4)}-4${digit.repeat(3)}-8${digit.repeat(3)}-${String(n).padStart(12, "0")}`;

// It focuses itself as it attaches, the line attach() runs.
const Terminal = defineComponent({
  props: { cell: { type: Object as () => Cell, required: true } },
  emits: ["status"],
  setup({ cell }, { emit }) {
    // A launcher and a script report "working" in their own setup, before the terminal attaches.
    if (cell.launcher || cell.command) emit("status", "working");
    const input = ref<HTMLElement | null>(null);
    onMounted(() => input.value && attachMayTakeFocus(input.value) && input.value.focus());
    // What a press on a terminal lands on: xterm's screen, beside its field.
    return () => [
      h("textarea", { ref: input, "data-slot": cellSlotKey(cell.id), "data-terminal": cell.uid }),
      h("div", { class: "xterm" }, h("div", { "data-screen": cell.uid })),
    ];
  },
});
const Grid = defineComponent({
  name: "TerminalGrid",
  props: { cells: { type: Array as () => Cell[], required: true }, expandedUid: { type: Number, default: null } },
  emits: ["close", "toggle-expand", "focus-cell", "run-spare", "cell-shortcut", "new-here", "status"],
  setup:
    (props, { emit }) =>
    () =>
      h(
        "div",
        props.cells.map((cell) =>
          h("div", { key: cell.uid, "data-uid": cell.uid, onFocusin: () => emit("focus-cell", cell.uid) }, [
            h(Terminal, { cell, onStatus: (status: string) => emit("status", cell.uid, status) }),
          ]),
        ),
      ),
});
const GridView = (await import("../../../src/components/GridView.vue")).default;

let wrapper: VueWrapper | null = null;
let idle: readonly number[] = [];
const upTo = (count: number, from = 0): number[] => Array.from({ length: count }, (_, n) => n + from);
const shown = (): number[] => [...document.querySelectorAll<HTMLElement>("[data-uid]")].map((tile) => Number(tile.dataset.uid));
const typingIn = (): number => Number(document.activeElement?.getAttribute("data-terminal") ?? NaN);
const stored = (): { cells: Cell[]; expanded: number | null } => JSON.parse(localStorage.getItem("grid_v2") ?? "{}");

const open = async (sortMode: string, page: number, more: { expanded?: number; count?: number } = {}): Promise<VueWrapper> => {
  const { expanded = null, count = COUNT } = more;
  const cells = upTo(count).map((uid) => ({ uid, id: uuid(uid, "c"), session: uuid(uid, "a"), cwd: `/w/${uid}` }));
  localStorage.setItem("grid_v2", JSON.stringify({ cells, expanded, page, nextUid: count, sortMode }));
  wrapper = mount(GridView, { attachTo: document.body, global: { stubs: { TerminalGrid: Grid, AppToolbar: true, SettingsModal: true } } });
  await flushPromises();
  return wrapper;
};

type Start = (grid: VueWrapper, from: number) => Promise<void>;
const fromCell =
  (event: string, payload: unknown): Start =>
  async (grid, from) => {
    grid.findComponent(Grid).vm.$emit(event, from, payload);
    await flushPromises();
  };
const fromPanel =
  (event: string, payload: unknown): Start =>
  async (grid, from) => {
    await fromCell("new-here", undefined)(grid, from);
    grid.findComponent(LaunchPanel).vm.$emit(event, payload);
    await flushPromises();
  };
const STARTS: Record<string, Start> = {
  "a terminal beside this one": fromCell("cell-shortcut", "terminal-new-adjacent"),
  "a script from the Run menu": fromCell("run-spare", SCRIPT),
  "a launcher from the panel": fromPanel("launch", { launcher: { shell: true, label: "shell" }, cwd: "/w" }),
  "a script from the panel": fromPanel("run", SCRIPT),
};
const typeIn = (uid: number): void => document.querySelector<HTMLElement>(`[data-terminal="${uid}"]`)?.focus();

let ranked: Record<string, number> = {};
const rankKnown = async (cwd: string, rank: number): Promise<void> => {
  ranked = { [cwd]: rank };
  await fetchDirConfig(cwd);
};

beforeEach(async () => {
  ranked = {};
  localStorage.clear();
  idle = [];
  await router.replace("/terminals");
  globalThis.fetch = vi.fn(async (url: RequestInfo | URL) => {
    const rows = upTo(COUNT).map((uid) => [uuid(uid, "a"), { working: !idle.includes(uid), waiting: false, event: null }]);
    if (String(url).includes("/api/activity")) return Response.json(Object.fromEntries(rows));
    const dir = String(url).includes("/api/dir-config") ? new URL(String(url), "https://test.invalid").searchParams.get("cwd") : null;
    if (dir !== null) return Response.json({ orderPriority: ranked[dir] });
    if (String(url).includes("/api/config")) return Response.json({ cwd: "/w" });
    if (String(url).includes("/api/sessions/unplaced")) return Response.json({ sessions: [] });
    return Response.json({});
  });
});
afterEach(() => {
  wrapper?.unmount();
  wrapper = null;
});

describe.each(Object.entries(STARTS))("%s", (_name, start) => {
  // It is sorted among the working ones, after the one it was opened from.
  it("is on the page of the sorted tiles that has it", async () => {
    idle = [15, 16, 17];
    const grid = await open("auto", 1);
    typeIn(7);
    await start(grid, 7);
    expect(shown()).toEqual([6, 7, NEW, 8, 9, 10, 11, 12, 13]);
    expect(typingIn()).toBe(NEW);
  });

  it("has the keyboard on a page turned to, where it is neither the first nor the last", async () => {
    idle = [7, 16, 17];
    const grid = await open("auto", 0);
    typeIn(7);
    await start(grid, 7);
    expect(shown()).toEqual([6, NEW, 8, 9, 10, 11, 12, 13, 14]);
    expect(typingIn()).toBe(NEW);
  });

  it("has the keyboard on a page of its own, after the idle ones", async () => {
    idle = upTo(COUNT);
    const grid = await open("auto", 0);
    typeIn(2);
    await start(grid, 2);
    expect(shown()).toEqual([NEW]);
    expect(typingIn()).toBe(NEW);
  });

  it("is beside the one it was opened from in manual order", async () => {
    const grid = await open("manual", 0);
    typeIn(2);
    await start(grid, 2);
    expect(shown()).toEqual([0, 1, 2, NEW, ...upTo(PAGE_SIZE - 4, 3)]);
    expect(typingIn()).toBe(NEW);
  });

  it("is on the next page after the last tile of one in manual order", async () => {
    const grid = await open("manual", 0);
    typeIn(PAGE_SIZE - 1);
    await start(grid, PAGE_SIZE - 1);
    expect(shown()).toEqual([NEW, ...upTo(PAGE_SIZE - 1, PAGE_SIZE)]);
    expect(typingIn()).toBe(NEW);
  });

  it("is the enlarged one when a terminal is enlarged", async () => {
    const grid = await open("auto", 0, { expanded: 4 });
    await start(grid, 4);
    expect(stored().expanded).toBe(NEW);
    expect(typingIn()).toBe(NEW);
  });
});

// The panel does not open on a full grid.
it.each(["a terminal beside this one", "a script from the Run menu"])("%s is not added to a full grid, which stays as it is", async (name) => {
  const grid = await open("manual", 0, { count: MAX_TERMINALS });
  typeIn(2);
  await STARTS[name]?.(grid, 2);
  expect(stored().cells).toHaveLength(MAX_TERMINALS);
  expect(shown()).toEqual(upTo(PAGE_SIZE));
  expect(typingIn()).toBe(2);
});

// The launch form reads the priority of every directory it offers, so it can be known before any cell is there.
describe("a terminal in a directory whose priority is already known", () => {
  it("is on the page its priority puts it on", async () => {
    await rankKnown("/ranked", 1);
    const grid = await open("priority", 1);
    typeIn(12);
    await fromPanel("launch", { launcher: { shell: true, label: "shell" }, cwd: "/ranked" })(grid, 12);
    expect(shown()).toEqual([NEW, 0, 1, 2, 3, 4, 5, 6, 7]);
    expect(typingIn()).toBe(NEW);
  });

  it("is there for a conversation opened again in it too", async () => {
    await rankKnown("/ranked-chat", 1);
    await open("priority", 1);
    typeIn(12);
    placeSpawnedChat({ id: uuid(0, "b"), agent: "claude", draft: false, resumedIn: "/ranked-chat" });
    await flushPromises();
    expect(shown()).toEqual([NEW, 0, 1, 2, 3, 4, 5, 6, 7]);
    expect(typingIn()).toBe(NEW);
  });
});

// The grid goes on running under a full-screen view, and the launch panel stays open over one (#4320).
describe("chosen with another screen in front of the grid", () => {
  const inFront = () => router.currentRoute.value.name;
  const fromOpenPanel =
    (event: string, payload: unknown): Start =>
    async (grid) => {
      grid.findComponent(LaunchPanel).vm.$emit(event, payload);
      await flushPromises();
    };
  const openPanelOver = async (grid: VueWrapper, screen: string): Promise<void> => {
    await fromCell("new-here", undefined)(grid, 2);
    await router.push(screen);
    await flushPromises();
  };
  const PANEL_STARTS: Record<string, Start> = {
    "an agent": fromOpenPanel("start", { dir: "/w", pick: { agent: "claude", customAgent: null }, choice: null, account: null }),
    "a conversation": fromOpenPanel("resume", { id: uuid(1, "b"), cwd: "/w", agent: "claude" }),
    "a launcher": fromOpenPanel("launch", { launcher: { shell: true, label: "shell" }, cwd: "/w" }),
    "a script": fromOpenPanel("run", SCRIPT),
  };

  it.each(Object.entries(PANEL_STARTS))("%s from the panel brings the grid to the front with it", async (_name, start) => {
    const grid = await open("manual", 0);
    await openPanelOver(grid, "/github");
    await start(grid, 2);
    expect(stored().cells).toHaveLength(COUNT + 1);
    expect(inFront()).toBe("terminals");
    expect(shown()).toContain(NEW);
    expect(typingIn()).toBe(NEW);
  });

  it.each(["a terminal beside this one", "a script from the Run menu"])("%s brings the grid to the front with it", async (name) => {
    const grid = await open("manual", 0);
    await router.push("/collections");
    await STARTS[name]?.(grid, 2);
    expect(inFront()).toBe("terminals");
    expect(shown()).toContain(NEW);
    expect(typingIn()).toBe(NEW);
  });

  it.each(["a terminal beside this one", "a script from the Run menu"])("%s leaves the screen when the grid is full", async (name) => {
    const grid = await open("manual", 0, { count: MAX_TERMINALS });
    await router.push("/github");
    await STARTS[name]?.(grid, 2);
    expect(stored().cells).toHaveLength(MAX_TERMINALS);
    expect(inFront()).toBe("github");
  });

  it("the panel leaves the screen, and stays open, when the grid filled up meanwhile", async () => {
    const grid = await open("manual", 0, { count: MAX_TERMINALS - 1 });
    await fromCell("new-here", undefined)(grid, 2);
    placeSpawnedChat({ id: uuid(0, "b"), agent: "claude", draft: false, aside: true });
    await router.push("/github");
    await flushPromises();
    await PANEL_STARTS["a launcher"]?.(grid, 2);
    expect(stored().cells).toHaveLength(MAX_TERMINALS);
    expect(inFront()).toBe("github");
    expect(grid.findComponent(LaunchPanel).exists()).toBe(true);
  });

  it("a script picked in the office's chat stays in the office", async () => {
    const grid = await open("manual", 0, { expanded: 2 });
    await router.push("/office");
    await flushPromises();
    await STARTS["a script from the Run menu"]?.(grid, 2);
    expect(inFront()).toBe("office");
  });

  it.each(["/office/documents", "/github"])("from the office it is on screen, not the terminal enlarged before the office: over %s", async (screen) => {
    const grid = await open("manual", 0, { expanded: 2 });
    await router.push("/office");
    await flushPromises();
    await openPanelOver(grid, screen);
    await PANEL_STARTS["a launcher"]?.(grid, 2);
    expect(inFront()).toBe("terminals");
    // The office may have started a conversation of its own.
    const launched = stored().cells.find((cell) => cell.launcher)?.uid;
    expect(launched).toBeDefined();
    expect(stored().expanded).toBe(launched);
    expect(typingIn()).toBe(launched);
  });
});

// What was gone to while a launch from the panel waited keeps the keyboard (#4320).
describe("typing elsewhere while the launch waited", () => {
  const goTypeIn = (field: HTMLElement | null): void => {
    field?.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    field?.focus();
  };
  const launchAfter = async (grid: VueWrapper, going: () => void, from = 2): Promise<void> => {
    await fromCell("new-here", undefined)(grid, from);
    const asked = onScreenNow();
    going();
    await flushPromises();
    grid.findComponent(LaunchPanel).vm.$emit("start", { dir: "/w", pick: { agent: "claude", customAgent: null }, choice: null, account: null }, asked);
    await flushPromises();
  };

  it("in another tile, which keeps it with the new terminal on the page", async () => {
    const grid = await open("manual", 0);
    await launchAfter(grid, () => goTypeIn(document.querySelector('[data-terminal="1"]')));
    expect(shown()).toContain(NEW);
    expect(typingIn()).toBe(1);
  });

  // The panel had the keyboard when the launch was asked for, so this is going somewhere too (#4326).
  it("in the terminal used last, which keeps it with the new one beside it", async () => {
    const grid = await open("manual", 0);
    typeIn(2);
    await launchAfter(grid, () => goTypeIn(document.querySelector('[data-terminal="2"]')));
    expect(shown()).toEqual([0, 1, 2, NEW, ...upTo(PAGE_SIZE - 4, 3)]);
    expect(typingIn()).toBe(2);
  });

  it("in the enlarged terminal used last, which stays enlarged", async () => {
    const grid = await open("manual", 0, { expanded: 2 });
    typeIn(2);
    await launchAfter(grid, () => goTypeIn(document.querySelector('[data-terminal="2"]')));
    expect(stored().cells).toHaveLength(COUNT + 1);
    expect(stored().expanded).toBe(2);
    expect(typingIn()).toBe(2);
  });

  it.each([{}, { expanded: 2 }])("not in the terminal used last, only before the launch: the new one has it (%o)", async (more) => {
    const grid = await open("manual", 0, more);
    goTypeIn(document.querySelector('[data-terminal="2"]'));
    await launchAfter(grid, () => document.body.dispatchEvent(new Event("pointerdown", { bubbles: true })));
    expect(typingIn()).toBe(NEW);
  });

  const terminalOf = (uid: number | undefined): HTMLElement | null => document.querySelector(`[data-terminal="${uid}"]`);
  const send = (target: Element | null, type: string): void => {
    target?.dispatchEvent(new Event(type, { bubbles: true, composed: true }));
  };

  // A terminal can take the keyboard by itself, when its host answers. What is done in it first counts.
  it.each(["keydown", "input", "pointerdown", "click"])("in a terminal that already had the keyboard, by one %s", async (type) => {
    const grid = await open("manual", 0);
    await launchAfter(grid, () => {
      typeIn(2);
      send(terminalOf(2), type);
    });
    expect(shown()).toContain(NEW);
    expect(typingIn()).toBe(2);
  });

  it("not where the keyboard went by itself during a press on something else", async () => {
    const grid = await open("manual", 0, { expanded: 2 });
    typeIn(2);
    await launchAfter(grid, () => {
      send(document.body, "pointerdown");
      typeIn(2);
    });
    expect(stored().expanded).toBe(NEW);
    expect(typingIn()).toBe(NEW);
  });

  it.each(["pointerdown", "click"])("in a terminal that already had the keyboard, by a %s on its screen", async (type) => {
    const grid = await open("manual", 0);
    await launchAfter(grid, () => {
      typeIn(2);
      send(document.querySelector('[data-screen="2"]'), type);
    });
    expect(typingIn()).toBe(2);
  });

  // A key that moves nothing can be pressed just as a terminal takes the keyboard by itself.
  it.each([
    { key: "Tab", typing: 2 },
    { key: "Shift", typing: NEW },
  ])("in the terminal used last, which got the keyboard with $key: $typing has it", async ({ key, typing }) => {
    const grid = await open("manual", 0);
    typeIn(2);
    await launchAfter(grid, () => {
      document.body.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
      typeIn(2);
    });
    expect(typingIn()).toBe(typing);
  });

  it("in a terminal closed since: the new one has it", async () => {
    const grid = await open("manual", 0);
    typeIn(1);
    await launchAfter(grid, () => {
      send(terminalOf(1), "keydown");
      grid.findComponent(Grid).vm.$emit("close", 1);
    });
    expect(shown()).not.toContain(1);
    expect(typingIn()).toBe(NEW);
  });

  it.each([
    { how: "alone in the grid", others: 0 },
    { how: "beside a conversation opened again", others: 1 },
  ])("in the launch form of the empty tile, which stays: $how", async ({ others }) => {
    const grid = await open("manual", 0, { count: 0 });
    const empty = shown()[0];
    upTo(others).forEach((n) => placeSpawnedChat({ id: uuid(n, "b"), agent: "claude", draft: false, aside: true }));
    await flushPromises();
    const other = shown().find((uid) => uid !== empty);
    if (other !== undefined) typeIn(other);
    await launchAfter(grid, () => goTypeIn(terminalOf(empty)));
    expect(shown()).toHaveLength(others + 2);
    expect(typingIn()).toBe(empty);
  });

  // The strip beside an enlarged terminal shows the other tiles, forms too.
  it.each([
    { how: "typed in, stays", typed: true, left: 3 },
    { how: "unused, closes", typed: false, left: 2 },
  ])("with a terminal enlarged, the launch form of the empty tile: $how", async ({ typed, left }) => {
    const grid = await open("manual", 0, { count: 0 });
    const empty = shown()[0];
    placeSpawnedChat({ id: uuid(0, "b"), agent: "claude", draft: false });
    await flushPromises();
    const other = stored().cells.find(({ session }) => session !== null)?.uid;
    grid.findComponent(Grid).vm.$emit("toggle-expand", other);
    await flushPromises();
    expect(stored().expanded).toBe(other);
    const gone = typed ? empty : other;
    await launchAfter(grid, () => goTypeIn(terminalOf(gone)));
    expect(stored().cells).toHaveLength(left);
    expect(stored().cells.some(({ uid }) => uid === empty)).toBe(typed);
    expect(stored().expanded).toBe(other);
    expect(typingIn()).toBe(gone);
  });

  it("in the last tile of a page, which goes out of sight as the new terminal's page is turned to: no terminal has it", async () => {
    const grid = await open("manual", 0);
    const last = PAGE_SIZE - 1;
    typeIn(last);
    await launchAfter(grid, () => goTypeIn(terminalOf(last)), last);
    expect(shown()).toEqual([NEW, ...upTo(PAGE_SIZE - 1, PAGE_SIZE)]);
    expect(typingIn()).toBeNaN();
  });

  it("in the terminal beside an empty tile, whose launch form closes", async () => {
    const grid = await open("manual", 0, { count: 0 });
    const empty = shown()[0];
    placeSpawnedChat({ id: uuid(0, "b"), agent: "claude", draft: false, aside: true });
    await flushPromises();
    const other = shown().find((uid) => uid !== empty);
    await launchAfter(grid, () => goTypeIn(terminalOf(other)));
    expect(shown()).toHaveLength(2);
    expect(shown()).not.toContain(empty);
    expect(typingIn()).toBe(other);
  });

  it("in nothing: the new terminal has it", async () => {
    const grid = await open("manual", 0);
    await launchAfter(grid, () => document.body.dispatchEvent(new Event("pointerdown", { bubbles: true })));
    expect(typingIn()).toBe(NEW);
  });

  // A plugin's form is in a shadow root, whose host is all the document names. Nothing is entered here: that keeps the screen by
  // itself (launchOverInput.spec.ts).
  it.each([
    { how: "a form gone to", field: "started", name: "accounting" },
    { how: "the field the launch was asked from", field: "asked", name: "terminals" },
  ])("inside a plugin on the screen in front: $how", async ({ field, name }) => {
    const grid = await open("manual", 0);
    await router.push("/accounting");
    const host = document.body.appendChild(document.createElement("div"));
    const form = host.attachShadow({ mode: "open" }).appendChild(document.createElement("input"));
    await launchAfter(grid, () => {
      if (field === "asked") form.focus();
      form.dispatchEvent(new Event("keydown", { bubbles: true, composed: true }));
      form.focus();
    });
    expect(stored().cells).toHaveLength(COUNT + 1);
    expect(router.currentRoute.value.name).toBe(name);
    host.remove();
  });

  it.each([
    { how: "gone to", going: goTypeIn, name: "collections" },
    { how: "typed in with the keyboard there already", going: (field: HTMLElement) => send(field, "keydown"), name: "collections" },
    { how: "pressed on its screen", going: (field: HTMLElement) => send(field.nextElementSibling, "pointerdown"), name: "collections" },
    { how: "gone since", going: (field: HTMLElement) => (send(field, "keydown"), field.remove()), name: "terminals" },
    { how: "left alone", going: () => undefined, name: "terminals" },
  ])("the terminal beside a collection, $how", async ({ going, name }) => {
    const grid = await open("manual", 0);
    await router.push("/collections");
    const beside = document.body.appendChild(document.createElement("textarea"));
    beside.className = "xterm-helper-textarea";
    const screen = document.body.appendChild(document.createElement("div"));
    screen.className = "xterm";
    beside.focus();
    await launchAfter(grid, () => going(beside));
    expect(stored().cells).toHaveLength(COUNT + 1);
    expect(router.currentRoute.value.name).toBe(name);
    beside.remove();
    screen.remove();
  });
});
