// The office shows one conversation. Closed, the grid used to enlarge the cell beside it, whatever terminal that was (#4219).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent, h, onMounted, ref, watch, type PropType } from "vue";
import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import { announceClosedSlot, announceSlotSession } from "../../../src/composables/slotAnnouncements";
import { OFFICE_SHOWN_KEY } from "../../../src/composables/gridLayoutMirror";
import { cellSlotKey } from "../../../src/components/cellSlotKey";
import { router } from "../../../src/router";
import { STATE_KEY, type Cell } from "../../../src/components/gridTabs";
import { enlargedMayStillTakeFocus, enlargedMayTakeFocus } from "../../../src/composables/sortEntrantFocus";

vi.mock("../../../src/composables/usePubSub", () => ({
  usePubSub: () => ({ subscribe: () => () => {}, onReconnect: () => () => {} }),
}));

const WORKSPACE = "/w";
// The server answers with the directory it runs the session in, which can be another spelling of the one asked for.
const RUNS_IN = "/private/w";
const uuid = (n: number, digit: string): string =>
  `${digit.repeat(8)}-${digit.repeat(4)}-4${digit.repeat(3)}-8${digit.repeat(3)}-${String(n).padStart(12, "0")}`;
const cellOf = (uid: number, cwd: string): Cell => ({ uid, id: uuid(uid, "c"), session: uuid(uid, "a"), cwd });

// A cell takes the keyboard as it becomes the enlarged one, and its chat does once its session is known, unless told not to:
// what Terminal.vue and TerminalCell.vue do.
const Tile = defineComponent({
  props: { cell: { type: Object as PropType<Cell>, required: true }, enlarged: { type: Boolean, required: true } },
  setup(props) {
    const input = ref<HTMLElement | null>(null);
    let mayFocus = false;
    const enlarge = (): void => {
      mayFocus = props.enlarged && enlargedMayTakeFocus(props.cell.uid);
      if (mayFocus) input.value?.focus();
    };
    onMounted(enlarge);
    watch(() => props.enlarged, enlarge);
    watch(
      () => props.cell.session,
      () => mayFocus && enlargedMayStillTakeFocus(props.cell.uid) && input.value?.focus(),
      { flush: "post" },
    );
    return () => h("div", { "data-uid": props.cell.uid }, [h("textarea", { ref: input, "data-terminal": props.cell.uid })]);
  },
});
const GridStub = defineComponent({
  name: "TerminalGrid",
  props: { cells: { type: Array as PropType<Cell[]>, required: true }, expandedUid: { type: Number as PropType<number | null>, default: null } },
  emits: ["close", "agent", "session", "cwd"],
  setup: (props) => () =>
    h(
      "div",
      props.cells.map((cell) => h(Tile, { key: cell.uid, cell, enlarged: cell.uid === props.expandedUid })),
    ),
});

const GridView = (await import("../../../src/components/GridView.vue")).default;

let mounted: VueWrapper | null = null;
let elsewhere: HTMLInputElement;

/** The grid at `path`, over these cells. */
async function gridAt(path: string, cells: Cell[], expanded: number | null = null) {
  localStorage.setItem(STATE_KEY, JSON.stringify({ cells, expanded, page: 0, nextUid: cells.length, sortMode: "manual" }));
  await router.push(path);
  mounted = mount(GridView, {
    attachTo: document.body,
    global: { stubs: { TerminalGrid: GridStub, AppToolbar: true, SettingsModal: true, OfficeDocumentTabs: true, RouterLink: true } },
  });
  await flushPromises();
  const grid = mounted.findComponent(GridStub);
  const enlargedCell = (): Cell | undefined => grid.props("cells").find(({ uid }) => uid === grid.props("expandedUid"));
  const closeEnlarged = async (): Promise<void> => {
    grid.vm.$emit("close", enlargedCell()?.uid);
    await flushPromises();
  };
  /** The enlarged cell starts its session, saying what TerminalCell says as it does. Its slot is announced instead when
   *  the cell has left the screen before the answer (useTerminalConnections.ts). */
  const startEnlarged = async (session: string, onScreen = true): Promise<void> => {
    const cell = enlargedCell();
    if (!cell) throw new Error("nothing is enlarged");
    grid.vm.$emit("agent", cell.uid, { agent: "claude", customAgent: null, account: null });
    await flushPromises();
    if (onScreen) {
      grid.vm.$emit("session", cell.uid, session);
      await flushPromises();
      grid.vm.$emit("cwd", cell.uid, RUNS_IN);
    } else announceSlotSession(cellSlotKey(cell.id), session, RUNS_IN);
    await flushPromises();
  };
  return { enlargedCell, closeEnlarged, startEnlarged };
}
const focusedTerminal = (): string | null => document.activeElement?.getAttribute("data-terminal") ?? null;

const typeIn = (uid: number): void => {
  document.querySelector<HTMLElement>(`[data-terminal="${uid}"]`)?.focus();
  expect(focusedTerminal()).toBe(String(uid));
};

beforeEach(() => {
  localStorage.clear();
  elsewhere = document.body.appendChild(document.createElement("input"));
  globalThis.fetch = vi.fn(
    async () => new Response(JSON.stringify({ cwd: WORKSPACE, home: "/home", cwdPresets: [], launchers: [], sessions: [] }), { status: 200 }),
  );
});
afterEach(async () => {
  mounted?.unmount();
  mounted = null;
  elsewhere.remove();
  await router.push("/terminals");
});

describe("a conversation closed in the office", () => {
  const chats = () => [cellOf(0, WORKSPACE), cellOf(1, "/repo"), cellOf(2, WORKSPACE)];

  it("gives its place to another conversation, which takes the keyboard it had", async () => {
    const { enlargedCell, closeEnlarged } = await gridAt("/office", chats());
    expect(enlargedCell()?.session).toBe(uuid(0, "a"));
    typeIn(0);
    await closeEnlarged();
    expect(enlargedCell()?.session).toBe(uuid(2, "a"));
    expect(focusedTerminal()).toBe(String(enlargedCell()?.uid));
  });

  it("does not take the keyboard from where the user is typing", async () => {
    const { enlargedCell, closeEnlarged } = await gridAt("/office", chats());
    elsewhere.focus();
    await closeEnlarged();
    expect(enlargedCell()?.session).toBe(uuid(2, "a"));
    expect(document.activeElement).toBe(elsewhere);
  });

  it("never gives it to another terminal: with none left, a new conversation is started", async () => {
    const { enlargedCell, closeEnlarged } = await gridAt("/office", [cellOf(0, WORKSPACE), cellOf(1, "/repo")]);
    await closeEnlarged();
    expect(enlargedCell()).toMatchObject({ cwd: WORKSPACE, session: null, autoStart: true });
  });

  it("gives a new conversation the keyboard the closed one had", async () => {
    const { enlargedCell, closeEnlarged, startEnlarged } = await gridAt("/office", [cellOf(0, WORKSPACE)]);
    typeIn(0);
    await closeEnlarged();
    await startEnlarged(uuid(9, "a"));
    expect(focusedTerminal()).toBe(String(enlargedCell()?.uid));
  });

  it.each([
    ["before it closed", true],
    ["while the new one was starting", false],
  ])("leaves the keyboard where the user went to type %s", async (_when, before) => {
    const { enlargedCell, closeEnlarged, startEnlarged } = await gridAt("/office", [cellOf(0, WORKSPACE)]);
    if (before) elsewhere.focus();
    else typeIn(0);
    await closeEnlarged();
    if (!before) elsewhere.focus();
    await startEnlarged(uuid(9, "a"));
    expect(enlargedCell()?.session).toBe(uuid(9, "a"));
    expect(document.activeElement).toBe(elsewhere);
  });

  // The answer comes a while after the close, and another tab stores its own changes in between or before.
  const anotherTabStores = (): void => {
    const theirs = JSON.parse(localStorage.getItem(STATE_KEY) ?? "{}");
    const parked = theirs.cells.map((cell: Cell) => (cell.cwd === "/repo" ? { ...cell, parked: true } : cell));
    localStorage.setItem(STATE_KEY, JSON.stringify({ ...theirs, cells: parked, sortMode: "auto" }));
    localStorage.setItem(OFFICE_SHOWN_KEY, "theirs");
  };
  const inStorage = () => {
    const { sortMode, cells } = JSON.parse(localStorage.getItem(STATE_KEY) ?? "{}");
    const rows: string[] = cells.map(({ session, cwd, parked }: Cell) => [session, cwd, parked ? "parked" : ""].join(" "));
    return { sortMode, cells: rows.sort(), shown: localStorage.getItem(OFFICE_SHOWN_KEY) };
  };
  const BOTH = { sortMode: "auto", cells: [`${uuid(1, "a")} /repo parked`, `${uuid(9, "a")} ${RUNS_IN} `], shown: "theirs" };

  it.each([
    ["on screen", true],
    ["off screen", false],
  ])("closed by the server, stores the new one, answered %s, and nothing else over what another tab stored", async (_where, onScreen) => {
    const { enlargedCell, startEnlarged } = await gridAt("/office", [cellOf(0, WORKSPACE), cellOf(1, "/repo")]);
    anotherTabStores();
    announceClosedSlot(cellSlotKey(enlargedCell()?.id ?? ""));
    await flushPromises();
    await startEnlarged(uuid(9, "a"), onScreen);
    expect(inStorage()).toEqual(BOTH);
  });

  // The button, an agent that ended, and one ended on request while it is connected all come this way.
  it("closed by its own cell, stores the new one and nothing else over what another tab stored since", async () => {
    const { closeEnlarged, startEnlarged } = await gridAt("/office", [cellOf(0, WORKSPACE), cellOf(1, "/repo")]);
    await closeEnlarged();
    anotherTabStores();
    await startEnlarged(uuid(9, "a"));
    expect(inStorage()).toEqual(BOTH);
  });

  it("remembers the new one as the conversation the office showed", async () => {
    const { closeEnlarged, startEnlarged } = await gridAt("/office", [cellOf(0, WORKSPACE)]);
    await closeEnlarged();
    await startEnlarged(uuid(9, "a"));
    expect(localStorage.getItem(OFFICE_SHOWN_KEY)).toBe(uuid(9, "a"));
  });

  it("on the terminals, still gives it to the cell beside it", async () => {
    const { enlargedCell, closeEnlarged } = await gridAt("/terminals", chats(), 0);
    await closeEnlarged();
    expect(enlargedCell()?.session).toBe(uuid(1, "a"));
  });
});
