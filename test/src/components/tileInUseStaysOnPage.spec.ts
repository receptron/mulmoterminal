// Sorted tiles with a full page: the terminal in use is not moved to another page by the sort (#4288). Through the grid the
// app mounts and with real focus.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent, h, nextTick, onMounted, ref, watch } from "vue";
import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import { router } from "../../../src/router";
import { PAGE_SIZE, type Cell } from "../../../src/components/gridTabs";
import { cellSlotKey } from "../../../src/components/cellSlotKey";
import { attachMayTakeFocus, enlargedMayTakeFocus } from "../../../src/composables/sortEntrantFocus";
import { takeAttachFocusHold } from "../../../src/composables/useTerminalConnections";
import { paletteTerminals } from "../../../src/composables/commandPalette";
import { placeSpawnedChat } from "../../../src/composables/useSpawnedChat";
import { openTerminalAt } from "../../../src/composables/useNewTerminal";
import { setActiveKeymap } from "../../../src/composables/activeKeymap";

const { heard } = vi.hoisted(() => ({ heard: new Map<string, Set<(data: unknown) => void>>() }));
vi.mock("../../../src/composables/usePubSub", () => {
  const nothing = () => () => undefined;
  const subscribe = (channel: string, hears: (data: unknown) => void) => {
    const all = heard.get(channel) ?? new Set();
    heard.set(channel, all.add(hears));
    return () => all.delete(hears);
  };
  return { usePubSub: () => ({ subscribe, onReconnect: nothing, onConnect: nothing }) };
});
vi.mock("../../../src/composables/useTerminalConnections", async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  focus: (key: string) => document.querySelector<HTMLElement>(`[data-slot="${key}"]`)?.focus(),
}));

const LAST = PAGE_SIZE - 1;
const COUNT = PAGE_SIZE + 3;
const uuid = (n: number, digit: string): string =>
  `${digit.repeat(8)}-${digit.repeat(4)}-4${digit.repeat(3)}-8${digit.repeat(3)}-${String(n).padStart(12, "0")}`;
const sessionOf = (uid: number): string => uuid(uid, "a");
const ARRIVING = uuid(99, "b");

// False for tiles that have no terminal yet, and so take no keyboard as they come on screen.
let attachesWithFocus = true;
let refocusesOnZoom = false;
// It focuses itself as it attaches unless told not to, the line attach() runs.
const Terminal = defineComponent({
  props: { cell: { type: Object as () => Cell, required: true }, expanded: Boolean, zoomed: Boolean },
  setup(props) {
    const { cell } = props;
    const input = ref<HTMLElement | null>(null);
    // Moving to the enlarged place or back drops the keyboard, and then it takes it again, as Terminal.vue does.
    watch(
      () => props.expanded,
      (expanded) => {
        if (!refocusesOnZoom) return;
        input.value?.blur();
        if ((expanded || !props.zoomed) && enlargedMayTakeFocus(cell.uid)) void nextTick(() => input.value?.focus());
      },
    );
    onMounted(() => {
      if (!input.value || takeAttachFocusHold(cellSlotKey(cell.id))) return;
      if (attachesWithFocus && attachMayTakeFocus(input.value)) input.value.focus();
    });
    // focus() finds a terminal by its slot, and does nothing for a cell that has none yet.
    const slot = attachesWithFocus ? cellSlotKey(cell.id) : undefined;
    return () => h("textarea", { ref: input, class: "xterm-helper-textarea", "data-slot": slot, "data-terminal": cell.uid });
  },
});
const Grid = defineComponent({
  name: "TerminalGrid",
  props: { cells: { type: Array as () => Cell[], required: true }, expandedUid: { type: Number, default: null } },
  emits: ["toggle-expand", "cwd", "close", "move", "focus-cell"],
  setup:
    (props, { emit }) =>
    () =>
      h(
        "div",
        props.cells.map((cell) =>
          h("div", { key: cell.uid, "data-uid": cell.uid, onFocusin: () => emit("focus-cell", cell.uid) }, [
            h(Terminal, { cell, expanded: props.expandedUid === cell.uid, zoomed: props.expandedUid !== null }),
          ]),
        ),
      ),
});
const GridView = (await import("../../../src/components/GridView.vue")).default;

let wrapper: VueWrapper | null = null;
let rows: Record<string, object> = {};
let unplaced: object[] = [];
let workspace = "/w/0";
const working = { working: true, waiting: false, event: null };
const open = async (sortMode = "auto", page = 0, count = COUNT): Promise<VueWrapper> => {
  const cells = Array.from({ length: count }, (_, uid) => ({ uid, id: uuid(uid, "c"), session: sessionOf(uid), cwd: `/w/${uid}` }));
  localStorage.setItem("grid_v2", JSON.stringify({ cells, expanded: null, page, nextUid: count, sortMode }));
  wrapper = mount(GridView, { attachTo: document.body, global: { stubs: { TerminalGrid: Grid, AppToolbar: true, SettingsModal: true } } });
  await flushPromises();
  return wrapper;
};
const shown = (): number[] => [...document.querySelectorAll<HTMLElement>("[data-uid]")].map((tile) => Number(tile.dataset.uid));
const typingIn = (): number | null => {
  const uid = document.activeElement?.getAttribute("data-terminal");
  return uid ? Number(uid) : null;
};
const typeIn = (uid: number): void => document.querySelector<HTMLElement>(`[data-terminal="${uid}"]`)?.focus();
const becomes = async (uid: number, row: object): Promise<void> => {
  rows[sessionOf(uid)] = row;
  heard.get("sessions")?.forEach((hears) => hears({ id: sessionOf(uid), ...row }));
  await flushPromises();
};
const stops = (uid: number): Promise<void> => becomes(uid, { working: false, waiting: false, event: null });
const leaveTile = (): void => {
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
};
const turnPage = async (page: number): Promise<void> => {
  await wrapper?.findAll('nav[aria-label="Grid tabs"] button')[page]?.trigger("click");
  await flushPromises();
};
const sweep = async (...sessions: object[]): Promise<void> => {
  unplaced = sessions;
  heard.get("sessions")?.forEach((hears) => hears({ id: ARRIVING, event: "created" }));
  await flushPromises();
};
const upTo = (count: number, from = 0): number[] => Array.from({ length: count }, (_, n) => n + from);

beforeEach(async () => {
  localStorage.clear();
  heard.clear();
  attachesWithFocus = true;
  refocusesOnZoom = false;
  unplaced = [];
  workspace = "/w/0";
  rows = Object.fromEntries(upTo(COUNT).map((uid) => [sessionOf(uid), working]));
  await router.replace("/terminals");
  globalThis.fetch = vi.fn(async (url: RequestInfo | URL) => {
    if (String(url).includes("/api/activity")) return Response.json(rows);
    if (String(url).includes("/api/config")) return Response.json({ cwd: workspace });
    if (String(url).includes("/api/sessions/unplaced")) return Response.json({ sessions: unplaced });
    return Response.json({});
  });
});
afterEach(() => {
  wrapper?.unmount();
  wrapper = null;
  setActiveKeymap({});
});

describe("the terminal in use on sorted tiles", () => {
  it("stays on the page when a session arrives ahead of it, and keeps the keyboard", async () => {
    await open();
    typeIn(LAST);
    placeSpawnedChat({ id: ARRIVING, agent: "claude", draft: false, aside: true }, { reveal: false });
    await flushPromises();
    expect(shown()).toEqual([COUNT, ...upTo(LAST - 1), LAST]);
    expect(typingIn()).toBe(LAST);
  });

  it("stays when another terminal calls ahead of it", async () => {
    await open();
    typeIn(LAST);
    await stops(COUNT - 1);
    expect(shown()).toEqual([COUNT - 1, ...upTo(LAST - 1), LAST]);
    expect(typingIn()).toBe(LAST);
  });

  it("stays on a later page when it would come up to an earlier one, and moves none of the others", async () => {
    await open("auto", 1);
    typeIn(PAGE_SIZE + 1);
    await stops(PAGE_SIZE + 1);
    expect(shown()).toEqual([PAGE_SIZE + 1, PAGE_SIZE, PAGE_SIZE + 2]);
    expect(typingIn()).toBe(PAGE_SIZE + 1);
  });

  it("stays while another screen is in front of the grid", async () => {
    await open();
    typeIn(LAST);
    await router.push("/github");
    await stops(COUNT - 1);
    await router.push("/terminals");
    await flushPromises();
    expect(shown()).toContain(LAST);
    expect(typingIn()).toBe(LAST);
  });

  it("moves within the page as the sort says", async () => {
    await open();
    typeIn(LAST);
    await stops(LAST);
    expect(shown()).toEqual([LAST, ...upTo(LAST)]);
    expect(typingIn()).toBe(LAST);
  });

  it("takes its sorted place with the next sort once another terminal is used, and using it moves no tile", async () => {
    await open();
    typeIn(LAST);
    await stops(COUNT - 1);
    const before = shown();
    typeIn(2);
    await flushPromises();
    expect(shown()).toEqual(before);
    await stops(2);
    expect(shown()).toEqual([2, COUNT - 1, 0, 1, ...upTo(LAST - 3, 3)]);
    expect(typingIn()).toBe(2);
  });

  it("takes its sorted place when the page is turned, and is there", async () => {
    await open();
    attachesWithFocus = false;
    typeIn(LAST);
    await stops(COUNT - 1);
    leaveTile();
    await turnPage(1);
    expect(shown()).toEqual([LAST, PAGE_SIZE, PAGE_SIZE + 1]);
    await turnPage(0);
    expect(shown()).toEqual([COUNT - 1, ...upTo(LAST)]);
  });

  it("makes way for the terminal gone to, when that is the one left out", async () => {
    await open();
    typeIn(LAST);
    await stops(COUNT - 1);
    expect(shown()).not.toContain(LAST - 1);
    paletteTerminals.value?.goTo(LAST - 1);
    await flushPromises();
    expect(typingIn()).toBe(LAST - 1);
    expect(shown()).toContain(LAST - 1);
  });

  it("makes way for a terminal opened here, when that is the one left out", async () => {
    await open();
    typeIn(LAST);
    for (const uid of upTo(LAST)) await stops(uid);
    // Idle, and after the other idle ones: the last place of the page.
    openTerminalAt("/w/new", cellSlotKey(uuid(LAST - 1, "c")), "claude");
    await flushPromises();
    expect(shown()).toEqual([...upTo(LAST - 1), COUNT, LAST]);
    expect(typingIn()).toBe(COUNT);
  });

  it("stays on the page it is on after it was enlarged", async () => {
    const grid = await open();
    attachesWithFocus = false;
    typeIn(0);
    leaveTile();
    grid.findComponent(Grid).vm.$emit("toggle-expand", LAST);
    await flushPromises();
    grid.findComponent(Grid).vm.$emit("toggle-expand", LAST);
    await flushPromises();
    expect(shown()).toEqual(upTo(PAGE_SIZE));
    await stops(COUNT - 1);
    expect(shown()).toContain(LAST);
  });

  it("goes where a sort just picked puts it", async () => {
    const grid = await open("manual");
    attachesWithFocus = false;
    typeIn(LAST);
    await stops(COUNT - 1);
    expect(shown()).toEqual(upTo(PAGE_SIZE));
    grid.findComponent({ name: "AppToolbar" }).vm.$emit("set-sort", "auto");
    await flushPromises();
    expect(shown()).toEqual([COUNT - 1, ...upTo(LAST)]);
  });

  it("does not come back to a page it was opened from in manual order", async () => {
    await open("manual");
    typeIn(0);
    openTerminalAt("/w/new", cellSlotKey(uuid(0, "c")), "claude");
    await flushPromises();
    expect(shown()).toHaveLength(PAGE_SIZE);
    expect(shown()).toEqual([0, COUNT, ...upTo(PAGE_SIZE - 2, 1)]);
  });

  it("goes to the next page in manual order when it is moved there", async () => {
    const grid = await open("manual");
    attachesWithFocus = false;
    typeIn(LAST);
    grid.findComponent(Grid).vm.$emit("move", LAST, 1);
    await flushPromises();
    expect(shown()).toEqual([...upTo(LAST), PAGE_SIZE]);
  });

  it("gives a terminal opened here the keyboard, not the tile that comes back as the one before is let go", async () => {
    await open("auto", 1);
    typeIn(PAGE_SIZE + 1);
    await stops(PAGE_SIZE + 1);
    openTerminalAt("/w/new", cellSlotKey(uuid(COUNT - 1, "c")), "claude");
    await stops(COUNT - 1);
    await flushPromises();
    expect(shown()).toContain(COUNT);
    expect(typingIn()).toBe(COUNT);
  });

  it("keeps the keyboard when one session arrives on another page and one unseen on this", async () => {
    await open("auto", 1);
    typeIn(COUNT - 1);
    await sweep({ id: ARRIVING, cwd: "/w/x" }, { id: uuid(98, "b"), cwd: "/w/y", reveal: false });
    expect(shown()).toEqual([LAST - 1, LAST, ...upTo(3, PAGE_SIZE)]);
    expect(typingIn()).toBe(COUNT - 1);
  });

  it("stays after a sort was picked that moved nothing", async () => {
    const grid = await open("manual");
    typeIn(LAST);
    grid.findComponent({ name: "AppToolbar" }).vm.$emit("set-sort", "auto");
    await flushPromises();
    await stops(COUNT - 1);
    expect(shown()).toContain(LAST);
    expect(typingIn()).toBe(LAST);
  });

  it("stays on the page a followed link turned to", async () => {
    await open();
    await router.push(`/terminals?session=${sessionOf(PAGE_SIZE)}`);
    await flushPromises();
    await stops(PAGE_SIZE);
    expect(shown()[0]).toBe(PAGE_SIZE);
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "a" }));
    await becomes(PAGE_SIZE, working);
    expect(shown()).toEqual([...upTo(LAST), PAGE_SIZE]);
    expect(typingIn()).toBe(PAGE_SIZE);
  });

  it("is not the office's chat once the office is left", async () => {
    workspace = `/w/${PAGE_SIZE}`;
    await open();
    await router.push("/office");
    await flushPromises();
    await router.push("/terminals");
    await flushPromises();
    expect(shown()).toEqual(upTo(PAGE_SIZE));
  });

  it("makes way for a chat the sweep had placed, shown from another screen", async () => {
    await open();
    for (const uid of upTo(LAST - 1)) await stops(uid);
    await sweep({ id: ARRIVING, cwd: "/w/x", reveal: false });
    rows[ARRIVING] = { working: false, waiting: false, event: null };
    typeIn(0);
    await flushPromises();
    typeIn(LAST);
    await stops(PAGE_SIZE);
    expect(shown()).not.toContain(COUNT);
    await router.push("/github");
    placeSpawnedChat({ id: ARRIVING, agent: "claude", draft: false });
    await flushPromises();
    expect(shown()).toContain(COUNT);
  });

  it("leaves a terminal opened here on the page while it has no keyboard, however often the one in use is clicked", async () => {
    await open();
    typeIn(LAST);
    await stops(COUNT - 1);
    for (const uid of upTo(LAST)) await stops(uid);
    attachesWithFocus = false;
    openTerminalAt("/w/new", cellSlotKey(uuid(LAST - 1, "c")), "claude");
    await flushPromises();
    leaveTile();
    typeIn(LAST);
    await flushPromises();
    expect(shown().slice(-2)).toEqual([COUNT, LAST]);
  });

  it("keeps the keyboard when another terminal ends and the tile left out comes back", async () => {
    const grid = await open();
    typeIn(LAST);
    await stops(COUNT - 1);
    grid.findComponent(Grid).vm.$emit("close", 0);
    await flushPromises();
    expect(shown()).toEqual([COUNT - 1, ...upTo(LAST - 1, 1), LAST]);
    expect(typingIn()).toBe(LAST);
  });

  it("makes way for the terminal gone to, however many arrived before", async () => {
    await open();
    typeIn(LAST);
    await sweep(...upTo(LAST).map((n) => ({ id: uuid(n, "d"), cwd: "/w/x", reveal: false })));
    expect(shown()).toEqual([...upTo(LAST, COUNT), LAST]);
    paletteTerminals.value?.goTo(0);
    await flushPromises();
    expect(typingIn()).toBe(0);
  });

  it("stays after a terminal was opened that has no input yet", async () => {
    await open();
    typeIn(LAST);
    attachesWithFocus = false;
    openTerminalAt("/w/new", cellSlotKey(uuid(LAST, "c")), "claude");
    await flushPromises();
    await stops(COUNT - 1);
    expect(shown()).toContain(LAST);
    expect(typingIn()).toBe(LAST);
  });

  it.each([
    { office: "/office", chat: PAGE_SIZE, chatTakesKeyboard: true, kept: LAST },
    { office: "/office", chat: 0, chatTakesKeyboard: true, kept: LAST - 1 },
    { office: "/office/documents", chat: 0, chatTakesKeyboard: false, kept: LAST },
  ])("is $kept once $office is left, its chat being $chat with the keyboard: $chatTakesKeyboard", async ({ office, chat, chatTakesKeyboard, kept }) => {
    workspace = `/w/${chat}`;
    await open();
    typeIn(LAST);
    attachesWithFocus = false;
    refocusesOnZoom = chatTakesKeyboard;
    await router.push(office);
    await flushPromises();
    await stops(COUNT - 1);
    await router.push("/terminals");
    await flushPromises();
    expect(shown()).toEqual([COUNT - 1, ...upTo(LAST - 1), kept]);
  });

  it("is still the one the keys act on after going to it on its own page", async () => {
    await open();
    typeIn(LAST);
    attachesWithFocus = false;
    await stops(COUNT - 1);
    paletteTerminals.value?.goTo(LAST);
    await flushPromises();
    expect(typingIn()).toBe(LAST);
    expect(paletteTerminals.value?.currentSlotKey()).toBe(cellSlotKey(uuid(LAST, "c")));
  });

  it("keeps the keyboard when a terminal ends and takes the last page with it", async () => {
    const grid = await open("auto", 1);
    const end = async (uid: number): Promise<void> => {
      grid.findComponent(Grid).vm.$emit("close", uid);
      await flushPromises();
    };
    typeIn(PAGE_SIZE);
    await end(COUNT - 1);
    await end(COUNT - 2);
    await stops(PAGE_SIZE);
    expect(shown()).toEqual([PAGE_SIZE]);
    await end(0);
    expect(shown()).toEqual([PAGE_SIZE, ...upTo(LAST, 1)]);
    expect(typingIn()).toBe(PAGE_SIZE);
  });

  it.each(["input", "button"])("leaves the keyboard in an %s outside the tiles when the terminal in use ends", async (tag) => {
    const grid = await open("manual");
    typeIn(0);
    const outside = document.body.appendChild(document.createElement(tag));
    outside.focus();
    grid.findComponent(Grid).vm.$emit("close", 0);
    await flushPromises();
    expect(shown()).toEqual(upTo(PAGE_SIZE, 1));
    expect(document.activeElement).toBe(outside);
    outside.remove();
  });

  it.each([true, false])("gives it to the one that comes when the terminal that had it ends, or nothing had it: %s", async (hadIt) => {
    const grid = await open("manual");
    typeIn(0);
    if (!hadIt) leaveTile();
    grid.findComponent(Grid).vm.$emit("close", 0);
    await flushPromises();
    expect(typingIn()).toBe(PAGE_SIZE);
  });

  it("gives it to none when a close elsewhere moves the terminal in use to the page before", async () => {
    const grid = await open("manual", 1, 2 * PAGE_SIZE + 1);
    typeIn(PAGE_SIZE);
    grid.findComponent(Grid).vm.$emit("close", 0);
    await flushPromises();
    expect(shown()).toEqual(upTo(PAGE_SIZE, PAGE_SIZE + 1));
    expect(typingIn()).toBeNull();
  });

  it.each([
    { what: "alone", quiet: [] },
    { what: "with one that stays unseen", quiet: [{ id: uuid(98, "b"), cwd: "/w/y", reveal: false }] },
  ])("stays when a session to be shown arrives, $what, whose place is on another page", async ({ quiet }) => {
    await open("auto", 0, 2 * PAGE_SIZE);
    for (const uid of upTo(PAGE_SIZE)) await stops(uid);
    typeIn(LAST);
    await sweep({ id: ARRIVING, cwd: "/w/x" }, ...quiet);
    expect(shown()).toContain(LAST);
    expect(typingIn()).toBe(LAST);
  });

  it("gives the keyboard to no other terminal when it is moved to the next page by hand", async () => {
    const grid = await open("manual");
    typeIn(LAST);
    grid.findComponent(Grid).vm.$emit("move", LAST, 1);
    await flushPromises();
    expect(shown()).toEqual([...upTo(LAST), PAGE_SIZE]);
    expect(typingIn()).toBeNull();
  });

  it("is not kept in manual order from a session to be shown, whose page is turned to", async () => {
    await open("manual");
    typeIn(LAST);
    await sweep({ id: ARRIVING, cwd: "/w/x" });
    expect(shown()).toEqual(upTo(4, PAGE_SIZE));
  });
});
