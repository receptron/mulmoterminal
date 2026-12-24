// A remote cell's terminal mounts only once the list of hosts has answered (#4239). Through the grid the app mounts and
// with real focus: when the user has gone to a terminal by then, the late one leaves the keyboard there.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent, h, onMounted, ref } from "vue";
import { pressing } from "../../../src/composables/pressedControl";
import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import { router } from "../../../src/router";
import { PAGE_SIZE, type Cell } from "../../../src/components/gridTabs";
import { cellSlotKey } from "../../../src/components/cellSlotKey";
import { mayConnect } from "../../../src/components/remoteHostStatus";
import { attachMayTakeFocus } from "../../../src/composables/sortEntrantFocus";
import { takeAttachFocusHold } from "../../../src/composables/useTerminalConnections";
import { paletteTerminals } from "../../../src/composables/commandPalette";
import { placeSpawnedChat } from "../../../src/composables/useSpawnedChat";
import { useInertWhileCovered } from "../../../src/composables/useInertWhileCovered";
import { gridSessionJump } from "../../../src/composables/gridSessionJump";
import { openCellAt, openTerminalAt, restoreCell } from "../../../src/composables/useNewTerminal";
import { configuredRemoteHosts, resetConfiguredRemoteHosts, useRemoteHostStatus } from "../../../src/composables/configuredRemoteHosts";
import { setActiveKeymap } from "../../../src/composables/activeKeymap";
import { REMOTE_HOST_IDS_ROUTE } from "../../../common/remoteHosts";

/** Has the grid look for sessions without a cell. */
const { sweeps } = vi.hoisted(() => ({ sweeps: new Set<() => void>() }));
vi.mock("../../../src/composables/usePubSub", () => ({
  usePubSub: () => ({
    subscribe: () => () => {},
    onReconnect: (sweep: () => void) => {
      sweeps.add(sweep);
      return () => sweeps.delete(sweep);
    },
  }),
}));
vi.mock("../../../src/composables/useTerminalConnections", async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  focus: (key: string) => document.querySelector<HTMLElement>(`[data-slot="${key}"]`)?.focus(),
}));

const HOST = "far";
const FIRST = PAGE_SIZE;
const [REMOTE_BEFORE, LOCAL, REMOTE_AFTER] = [FIRST, FIRST + 1, FIRST + 2];
const uuid = (n: number, digit: string): string =>
  `${digit.repeat(8)}-${digit.repeat(4)}-4${digit.repeat(3)}-8${digit.repeat(3)}-${String(n).padStart(12, "0")}`;
const sessionOf = (uid: number): string => uuid(uid, "a");
const cellOf = (uid: number, remoteHost: string | null): Cell => ({
  uid,
  id: uuid(uid, "c"),
  session: sessionOf(uid),
  cwd: `/w/${uid}`,
  ...(remoteHost ? { remoteHost } : {}),
});

// The terminal: it focuses itself as it attaches unless told not to, the line attach() runs.
const Terminal = defineComponent({
  props: { cell: { type: Object as () => Cell, required: true } },
  setup({ cell }) {
    const input = ref<HTMLElement | null>(null);
    onMounted(() => input.value && !takeAttachFocusHold(cellSlotKey(cell.id)) && attachMayTakeFocus(input.value) && input.value.focus());
    return () => h("textarea", { ref: input, class: "xterm-helper-textarea", "data-slot": cellSlotKey(cell.id), "data-terminal": cell.uid });
  },
});
const Tile = defineComponent({
  props: { cell: { type: Object as () => Cell, required: true } },
  emits: ["toggle-expand"],
  setup({ cell }, { emit }) {
    const status = useRemoteHostStatus(cell.remoteHost);
    return () =>
      h("div", { "data-uid": cell.uid }, [
        h("button", { "data-enlarge": cell.uid, onClick: (event: Event) => pressing(event, () => emit("toggle-expand")) }),
        ...(mayConnect(status.value) ? [h(Terminal, { cell })] : []),
      ]);
  },
});
const Grid = defineComponent({
  name: "TerminalGrid",
  props: { cells: { type: Array as () => Cell[], required: true }, expandedUid: { type: Number, default: null } },
  emits: ["toggle-expand", "cwd", "close", "focus-cell"],
  setup(props, { emit }) {
    const stage = ref<HTMLElement | null>(null);
    useInertWhileCovered(stage, {
      enlargedUid: () => props.expandedUid,
      lentUid: () => null,
      allUids: () => props.cells.map((cell) => cell.uid),
      focus: (uid) => document.querySelector<HTMLElement>(`[data-terminal="${uid}"]`)?.focus(),
    });
    return () =>
      h(
        "div",
        { ref: stage },
        props.cells.map((cell) => h(Tile, { key: cell.uid, cell, onToggleExpand: () => emit("toggle-expand", cell.uid) })),
      );
  },
});
const GridView = (await import("../../../src/components/GridView.vue")).default;

let answerHosts = (): void => undefined;
let hostsReadable = true;
let unplaced: object[] = [];
let wrapper: VueWrapper | null = null;
const open = async (
  remotes: number[],
  count = FIRST + 3,
  expanded: number | null = null,
  hostOf: Record<number, string> = {},
  sortMode = "manual",
  stubs: Record<string, boolean> = {},
): Promise<VueWrapper> => {
  const cells = Array.from({ length: count }, (_, uid) => cellOf(uid, remotes.includes(uid) ? (hostOf[uid] ?? HOST) : null));
  localStorage.setItem("grid_v2", JSON.stringify({ cells, expanded, page: 0, nextUid: count, sortMode }));
  wrapper = mount(GridView, { attachTo: document.body, global: { stubs: { TerminalGrid: Grid, AppToolbar: true, SettingsModal: true, ...stubs } } });
  await flushPromises();
  return wrapper;
};
const typingIn = (): number | null => {
  const uid = document.activeElement?.getAttribute("data-terminal");
  return uid ? Number(uid) : null;
};
const hostsAnswer = async (): Promise<void> => {
  answerHosts();
  await flushPromises();
};
const pressEnlarge = (uid: number): void => {
  const button = document.querySelector<HTMLElement>(`[data-enlarge="${uid}"]`);
  button?.focus();
  button?.click();
};
const turnPage = async (grid: VueWrapper): Promise<void> => {
  await grid.findAll('nav[aria-label="Grid tabs"] button')[1]?.trigger("click");
  await flushPromises();
};
const goToRemote = async (): Promise<void> => {
  paletteTerminals.value?.goTo(REMOTE_AFTER);
  await flushPromises();
};

beforeEach(async () => {
  hostsReadable = true;
  unplaced = [];
  localStorage.clear();
  resetConfiguredRemoteHosts();
  await router.replace("/terminals");
  const answered = new Promise<void>((resolve) => (answerHosts = resolve));
  globalThis.fetch = vi.fn(async (url: RequestInfo | URL) => {
    // Every directory here ranks first; a remote cell has no rank on this machine.
    if (String(url).includes("/api/dir-config")) return Response.json({ orderPriority: 1 });
    if (String(url).includes("/api/config")) return Response.json({ cwd: "/w/0" });
    if (String(url).includes("/api/sessions/unplaced")) return Response.json({ sessions: unplaced });
    if (!String(url).includes(REMOTE_HOST_IDS_ROUTE)) return Response.json({});
    await answered;
    if (!hostsReadable) return new Response("", { status: 500 });
    return Response.json({ ids: [HOST] });
  });
});
afterEach(() => {
  wrapper?.unmount();
  wrapper = null;
  setActiveKeymap({});
});

describe("a remote terminal that arrives after the user went to another", () => {
  it.each([
    ["the palette", () => paletteTerminals.value?.goTo(LOCAL)],
    ["a session jump", () => gridSessionJump.value?.goTo(sessionOf(LOCAL))],
    ["a link", () => router.push(`/terminals?session=${sessionOf(LOCAL)}`)],
  ])("leaves the keyboard there: %s", async (_how, go) => {
    await open([REMOTE_BEFORE, REMOTE_AFTER]);
    await go();
    await flushPromises();
    expect(typingIn()).toBe(LOCAL);
    await hostsAnswer();
    expect(document.querySelectorAll("[data-terminal]")).toHaveLength(3);
    expect(typingIn()).toBe(LOCAL);
  });

  it("leaves it with the terminal a page turned by hand gave it to", async () => {
    const grid = await open([REMOTE_BEFORE, REMOTE_AFTER]);
    await turnPage(grid);
    expect(typingIn()).toBe(LOCAL);
    await hostsAnswer();
    expect(typingIn()).toBe(LOCAL);
  });

  it("leaves it with the enlarged terminal, though every cell comes with it", async () => {
    const grid = await open([REMOTE_BEFORE, REMOTE_AFTER]);
    grid.findComponent(Grid).vm.$emit("toggle-expand", 0);
    await flushPromises();
    document.querySelector<HTMLElement>('[data-terminal="0"]')?.focus();
    await hostsAnswer();
    expect(typingIn()).toBe(0);
  });

  it("leaves it when the list could not be read, which connects the remote ones too", async () => {
    hostsReadable = false;
    await open([REMOTE_BEFORE, REMOTE_AFTER]);
    paletteTerminals.value?.goTo(LOCAL);
    await flushPromises();
    await hostsAnswer();
    expect(document.querySelectorAll("[data-terminal]")).toHaveLength(3);
    expect(typingIn()).toBe(LOCAL);
  });

  // The palette stays open over the grid; the neighbour is enlarged by the removal, not by the user.
  it("leaves it in a field over the grid when the enlarged cell closed by itself", async () => {
    const grid = await open([1], 3);
    grid.findComponent(Grid).vm.$emit("toggle-expand", 0);
    await flushPromises();
    const field = document.body.appendChild(document.createElement("input"));
    field.focus();
    grid.findComponent(Grid).vm.$emit("close", 0);
    await flushPromises();
    expect(grid.findComponent(Grid).props("expandedUid")).toBe(1);
    await hostsAnswer();
    expect(document.querySelector('[data-terminal="1"]')).not.toBeNull();
    expect(document.activeElement).toBe(field);
    field.remove();
  });

  it("leaves it on the page shown at load", async () => {
    await open([1, 3]);
    document.querySelector<HTMLElement>('[data-terminal="2"]')?.focus();
    await hostsAnswer();
    expect(typingIn()).toBe(2);
  });

  it("leaves it with the terminal a link opened the grid at", async () => {
    await router.push(`/terminals?session=${sessionOf(LOCAL)}`);
    await open([REMOTE_BEFORE, REMOTE_AFTER]);
    expect(typingIn()).toBe(LOCAL);
    await hostsAnswer();
    expect(document.querySelectorAll("[data-terminal]")).toHaveLength(3);
    expect(typingIn()).toBe(LOCAL);
  });

  it("leaves it with the last one gone to, after a remote one", async () => {
    await open([REMOTE_BEFORE, REMOTE_AFTER]);
    paletteTerminals.value?.goTo(REMOTE_AFTER);
    await flushPromises();
    paletteTerminals.value?.goTo(LOCAL);
    await flushPromises();
    await hostsAnswer();
    expect(typingIn()).toBe(LOCAL);
  });

  it("leaves it with the last one restored", async () => {
    await open([], FIRST);
    restoreCell({ session: sessionOf(20), cwd: "/w/r", remoteHost: HOST });
    restoreCell({ session: sessionOf(21), cwd: "/w/l" });
    await flushPromises();
    const local = typingIn();
    expect(local).not.toBeNull();
    await hostsAnswer();
    expect(typingIn()).toBe(local);
  });

  it.each([
    ["one alone on its page", [REMOTE_BEFORE, LOCAL, REMOTE_AFTER], turnPage],
    ["the one gone to", [REMOTE_BEFORE, REMOTE_AFTER], goToRemote],
  ])("leaves it in a field used since, though it was for %s", async (_what, remotes, go) => {
    const grid = await open(remotes);
    await go(grid);
    const note = document.querySelector(`[data-uid="${REMOTE_AFTER}"]`)?.appendChild(document.createElement("input"));
    note?.focus();
    await hostsAnswer();
    expect(document.querySelectorAll("[data-terminal]")).toHaveLength(3);
    expect(document.activeElement).toBe(note);
  });

  // An agent's drawing enlarges a cell too, so an enlargement says nothing about the field in use.
  it("leaves it in a field over the grid when the remote one is enlarged", async () => {
    const grid = await open([1], 3);
    const field = document.body.appendChild(document.createElement("input"));
    field.focus();
    grid.findComponent(Grid).vm.$emit("toggle-expand", 1);
    await flushPromises();
    await hostsAnswer();
    expect(document.querySelector('[data-terminal="1"]')).not.toBeNull();
    expect(document.activeElement).toBe(field);
    field.remove();
  });

  it("leaves it with a terminal of the filmstrip, which is on screen beside the enlarged one", async () => {
    const grid = await open([1], 3, 1);
    grid.findComponent({ name: "AppToolbar" }).vm.$emit("toggle-view");
    await flushPromises();
    document.querySelector<HTMLElement>('[data-terminal="0"]')?.focus();
    await hostsAnswer();
    expect(typingIn()).toBe(0);
  });

  // Enter on it is still to come, and must not go to the terminal that arrives.
  it("leaves it on a page's tab that only has focus", async () => {
    const grid = await open([1], FIRST + 1);
    const tab = grid.findAll<HTMLElement>('nav[aria-label="Grid tabs"] button')[1];
    tab?.element.focus();
    await hostsAnswer();
    expect(document.activeElement).toBe(tab?.element);
  });

  it.each([
    ["page-next", 0],
    ["page-prev", 2],
  ])("leaves it on the tab of a third page when a key turned the page: %s", async (action, from) => {
    const secondPage = Array.from({ length: PAGE_SIZE }, (_, n) => FIRST + n);
    const grid = await open(secondPage, 2 * PAGE_SIZE + 1);
    const tab = (page: number): HTMLElement | undefined => grid.findAll<HTMLElement>('nav[aria-label="Grid tabs"] button')[page]?.element;
    tab(from)?.click();
    setActiveKeymap({ [action]: "F5" });
    await flushPromises();
    tab(2 - from)?.focus();
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "F5", bubbles: true }));
    await flushPromises();
    await hostsAnswer();
    expect(document.querySelector(`[data-terminal="${FIRST}"]`)).not.toBeNull();
    expect(document.activeElement).toBe(tab(2 - from));
  });

  it("leaves it on the tab of a third page when another tab is pressed without taking focus", async () => {
    const secondPage = Array.from({ length: PAGE_SIZE }, (_, n) => FIRST + n);
    const grid = await open(secondPage, 2 * PAGE_SIZE + 1);
    const tabs = grid.findAll<HTMLElement>('nav[aria-label="Grid tabs"] button');
    tabs[2]?.element.focus();
    tabs[1]?.element.click();
    await flushPromises();
    await hostsAnswer();
    expect(document.querySelector(`[data-terminal="${FIRST}"]`)).not.toBeNull();
    expect(document.activeElement).toBe(tabs[2]?.element);
  });

  it("leaves it on the enlarge button of a cell that something else enlarged", async () => {
    const grid = await open([1], 3);
    const button = document.querySelector<HTMLElement>('[data-enlarge="1"]');
    button?.focus();
    grid.findComponent(Grid).vm.$emit("toggle-expand", 1);
    await flushPromises();
    await hostsAnswer();
    expect(document.querySelector('[data-terminal="1"]')).not.toBeNull();
    expect(document.activeElement).toBe(button);
  });

  it("leaves it on the enlarge button of another cell when one was enlarged before", async () => {
    const grid = await open([1, 2], 3);
    grid.findComponent(Grid).vm.$emit("toggle-expand", 1);
    await flushPromises();
    const button = document.querySelector<HTMLElement>('[data-enlarge="2"]');
    button?.focus();
    await hostsAnswer();
    expect(document.activeElement).toBe(button);
  });

  it("leaves it with the terminal it is in when a remote one beside it was gone to", async () => {
    await open([1], 3);
    document.querySelector<HTMLElement>('[data-terminal="0"]')?.focus();
    paletteTerminals.value?.goTo(1);
    await flushPromises();
    await hostsAnswer();
    expect(typingIn()).toBe(0);
  });

  it("leaves it with a terminal opened on that page", async () => {
    await open([REMOTE_BEFORE], FIRST + 1);
    openTerminalAt("/w/new", null);
    await flushPromises();
    const opened = typingIn();
    expect(opened).toBeGreaterThan(REMOTE_BEFORE);
    await hostsAnswer();
    expect(typingIn()).toBe(opened);
  });
});

// A chat the server started turns to the page it is on, here one with a remote cell that has not come yet.
describe("a page turned by a cell the server added", () => {
  it("leaves the keyboard in a field over the grid", async () => {
    const grid = await open([FIRST], FIRST + 1);
    placeSpawnedChat({ id: sessionOf(30), agent: "claude", draft: false }, { reveal: false });
    await flushPromises();
    const field = document.body.appendChild(document.createElement("input"));
    field.focus();
    const shown = grid.findComponent(Grid).props("cells");
    expect(shown.map((cell) => cell.uid)).toEqual([FIRST, FIRST + 1]);
    await hostsAnswer();
    expect(document.querySelector(`[data-terminal="${FIRST}"]`)).not.toBeNull();
    expect(document.activeElement).toBe(field);
    field.remove();
  });
});

describe("a remote terminal that the keyboard is meant for", () => {
  it.each([REMOTE_BEFORE, REMOTE_AFTER])("takes it when it is the one gone to (%i)", async (uid) => {
    await open([REMOTE_BEFORE, REMOTE_AFTER]);
    paletteTerminals.value?.goTo(uid);
    await flushPromises();
    await hostsAnswer();
    expect(typingIn()).toBe(uid);
  });

  it("takes it when it comes on screen enlarged", async () => {
    const grid = await open([REMOTE_BEFORE, REMOTE_AFTER]);
    grid.findComponent(Grid).vm.$emit("toggle-expand", REMOTE_BEFORE);
    await flushPromises();
    await hostsAnswer();
    expect(typingIn()).toBe(REMOTE_BEFORE);
  });

  it("takes it from the button that enlarged it", async () => {
    await open([1], 3);
    pressEnlarge(1);
    await flushPromises();
    await hostsAnswer();
    expect(typingIn()).toBe(1);
  });

  it.each([
    ["beside a local one", [1]],
    ["beside another remote one", [0, 1, 2]],
  ])("takes it when it was enlarged at load, %s", async (_beside, remotes) => {
    await open(remotes, 3, 1);
    await hostsAnswer();
    expect(typingIn()).toBe(1);
  });

  it("takes it when it is enlarged in the patch the list answers in", async () => {
    const grid = await open([1], 3);
    document.querySelector<HTMLElement>('[data-terminal="0"]')?.focus();
    configuredRemoteHosts().value = { state: "known", ids: [HOST] };
    grid.findComponent(Grid).vm.$emit("toggle-expand", 1);
    await flushPromises();
    expect(typingIn()).toBe(1);
  });

  it("takes it when the list answers in the patch it is opened in", async () => {
    await open([REMOTE_BEFORE], FIRST + 1);
    configuredRemoteHosts();
    openCellAt({ session: null, cwd: "/w/new", remoteHost: HOST }, null);
    configuredRemoteHosts().value = { state: "known", ids: [HOST] };
    await flushPromises();
    expect(typingIn()).toBeGreaterThan(REMOTE_BEFORE);
  });

  it("takes it when a key turned to its page out of an enlarged terminal", async () => {
    await open([FIRST], FIRST + 1, 0);
    setActiveKeymap({ "page-next": "F5" });
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "F5", bubbles: true }));
    await flushPromises();
    await hostsAnswer();
    expect(typingIn()).toBe(FIRST);
  });

  it("takes it when nothing has it and the one gone to turns out to have no host", async () => {
    await open([0, 1], 2, null, { 0: "removed" });
    paletteTerminals.value?.goTo(0);
    await flushPromises();
    await hostsAnswer();
    expect(document.querySelectorAll("[data-terminal]")).toHaveLength(1);
    expect(typingIn()).toBe(1);
  });

  it("takes it when nothing has it", async () => {
    await open([1]);
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    await hostsAnswer();
    expect(typingIn()).toBe(1);
  });

  // Enlarging brought it on screen for another cell; that choice is over by the time the list answers.
  it("takes it on a page turned to after an enlargement ended", async () => {
    const grid = await open([REMOTE_BEFORE], FIRST + 1);
    grid.findComponent(Grid).vm.$emit("toggle-expand", 0);
    await flushPromises();
    grid.findComponent(Grid).vm.$emit("toggle-expand", 0);
    await flushPromises();
    await hostsAnswer();
    const button = grid.findAll<HTMLElement>('nav[aria-label="Grid tabs"] button')[1];
    button?.element.focus();
    await turnPage(grid);
    expect(typingIn()).toBe(REMOTE_BEFORE);
  });

  it.each([
    ["when it was just opened", () => undefined],
    ["also after another cell changed meanwhile", (grid: VueWrapper) => grid.findComponent(Grid).vm.$emit("cwd", FIRST, "/w/moved")],
  ])("takes it %s", async (_when, meanwhile) => {
    const grid = await open([], FIRST + 1);
    openCellAt({ session: null, cwd: "/w/new", remoteHost: HOST }, null);
    await flushPromises();
    expect(document.activeElement).toBe(document.body);
    meanwhile(grid);
    await flushPromises();
    await hostsAnswer();
    expect(typingIn()).toBeGreaterThan(FIRST);
  });

  it("takes it from the page's own button when the page has nothing else", async () => {
    const grid = await open([REMOTE_BEFORE, LOCAL, REMOTE_AFTER]);
    const button = grid.findAll<HTMLElement>('nav[aria-label="Grid tabs"] button')[1];
    button?.element.focus();
    await turnPage(grid);
    await hostsAnswer();
    expect([REMOTE_BEFORE, LOCAL, REMOTE_AFTER]).toContain(typingIn());
  });
});

describe("a remote terminal started from the panel over another screen", () => {
  const startFromPanel = async (event: "start-remote" | "resume-remote"): Promise<void> => {
    // The panel itself does not hand the keyboard back when what it starts is remote.
    const grid = await open([], 2, null, {}, "manual", { LaunchPanel: true });
    document.querySelector<HTMLElement>('[data-terminal="0"]')?.focus();
    grid.findComponent({ name: "AppToolbar" }).vm.$emit("add-terminal");
    await flushPromises();
    await router.push("/github");
    await flushPromises();
    expect(typingIn()).toBeNull();
    const start = { host: HOST, dir: "/w/0", agent: "shell" };
    grid
      .findComponent({ name: "LaunchPanel" })
      .vm.$emit(event, event === "start-remote" ? start : { host: HOST, id: sessionOf(40), cwd: "/w/0", agent: "claude" });
    await flushPromises();
    expect(router.currentRoute.value.name).toBe("terminals");
  };

  it.each(["start-remote", "resume-remote"] as const)("gets the keyboard when its host answers, not the terminal that had it before: %s", async (event) => {
    await startFromPanel(event);
    expect(typingIn()).toBeNull();
    await hostsAnswer();
    expect(typingIn()).toBe(2);
  });

  it.each([
    ["opened", () => openCellAt({ session: null, cwd: "/w/new", remoteHost: HOST }, null)],
    ["reopened", () => restoreCell({ session: sessionOf(41), cwd: "/w/new", remoteHost: HOST })],
  ])("gets it as well when its cell is %s over that screen", async (_how, place) => {
    await open([], 2);
    document.querySelector<HTMLElement>('[data-terminal="0"]')?.focus();
    await router.push("/github");
    await flushPromises();
    place();
    await flushPromises();
    expect(typingIn()).toBeNull();
    await hostsAnswer();
    expect(typingIn()).toBe(2);
  });

  it("leaves it with the terminal the user goes to before that", async () => {
    await startFromPanel("start-remote");
    paletteTerminals.value?.goTo(1);
    await flushPromises();
    await hostsAnswer();
    expect(typingIn()).toBe(1);
  });

  it("does not keep it from the terminal that had it once the user only looks at a screen and comes back", async () => {
    await startFromPanel("start-remote");
    document.querySelector<HTMLElement>('[data-terminal="1"]')?.focus();
    await router.push("/github");
    await flushPromises();
    await router.push("/terminals");
    await flushPromises();
    expect(typingIn()).toBe(1);
  });
});

describe("a session found without a cell", () => {
  const sweep = async (...rows: object[]): Promise<void> => {
    unplaced = rows;
    sweeps.forEach((look) => look());
    await flushPromises();
  };
  // In a folder whose rank is known, so it is sorted as it comes.
  const quiet = { id: sessionOf(30), agent: "claude", cwd: "/w/0", reveal: false };

  const here = { ...quiet, id: sessionOf(0), reveal: true };
  it.each([
    ["alone", [quiet]],
    ["beside one to be shown that has its cell already", [here, quiet]],
  ])("leaves the keyboard where it is when it moves another terminal onto a sorted page: %s", async (_how, rows) => {
    const grid = await open([FIRST - 1, FIRST], FIRST + 1, null, {}, "priority");
    await hostsAnswer();
    await turnPage(grid);
    expect(typingIn()).toBe(FIRST);
    await sweep(...rows);
    expect(
      grid
        .findComponent(Grid)
        .props("cells")
        .map((cell) => cell.uid),
    ).toEqual([FIRST - 1, FIRST]);
    expect(document.querySelector(`[data-terminal="${FIRST - 1}"]`)).not.toBeNull();
    expect(typingIn()).toBe(FIRST);
  });

  it("gives it to one that is to be shown, beside one that is not", async () => {
    await open([], 2);
    await sweep({ ...quiet, id: sessionOf(31), reveal: true }, quiet);
    expect(typingIn()).toBe(2);
  });
});
