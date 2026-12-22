// #4086 review: a sort that brings two cells on screen, one of them marked by a close notice, in the
// order GridView registers the two watchers. The tile stands in for a terminal: on mount it focuses
// itself unless told not to, the line attach() runs.
import { describe, it, expect, vi, afterEach } from "vitest";
import { computed, defineComponent, h, nextTick, onMounted, ref } from "vue";
import { mount } from "@vue/test-utils";
import { useSortReorderFocus } from "../../../src/composables/useSortReorderFocus";
import { useCellCloseNotice } from "../../../src/composables/useCellCloseNotice";
import { attachMayTakeFocus, enlargedMayTakeFocus, isHeldUntilAttach, releaseHeldUntilAttach } from "../../../src/composables/sortEntrantFocus";
import { announceClosedSlot } from "../../../src/composables/slotAnnouncements";
import { cellSlotKey } from "../../../src/components/cellSlotKey";
import { closeCell, type Cell, type GridState } from "../../../src/components/gridTabs";

const pubsub = vi.hoisted(() => ({ handlers: new Map<string, (data: unknown) => void>() }));
vi.mock("../../../src/composables/usePubSub", () => ({
  usePubSub: () => ({
    subscribe: (channel: string, handler: (data: unknown) => void) => {
      pubsub.handlers.set(channel, handler);
      return () => pubsub.handlers.delete(channel);
    },
    onReconnect: () => () => {},
  }),
}));
vi.mock("../../../src/composables/useTerminalConnections", () => ({
  release: () => {},
  slotLive: () => false,
  takeAttachFocusHold: () => false,
}));
// The list of remote hosts has not answered yet: a remote cell renders no terminal until it does.
vi.mock("../../../src/composables/configuredRemoteHosts", async () => {
  const configured = (await import("vue")).ref({ state: "loading" });
  return { configuredRemoteHosts: () => configured };
});

const PAGE_SIZE = 3;
const CLOSED = "c1c1c1c1-0000-4000-8000-000000000001";
const sessionOf = (uid: number): string => (uid === 3 ? CLOSED : `0000000${uid}-0000-4000-8000-000000000000`);
const cellOf = (uid: number): Cell => ({ uid, id: `cell-${uid}`, session: sessionOf(uid), cwd: null });
const cells = ref<Cell[]>([0, 1, 2, 3, 4].map(cellOf));
const order = ref<number[]>([0, 1, 2, 3, 4]);

const Tile = defineComponent({
  props: { uid: { type: Number, required: true }, waiting: { type: Boolean, default: false } },
  setup(props) {
    const input = ref<HTMLTextAreaElement | null>(null);
    onMounted(() => {
      if (!props.waiting && input.value && attachMayTakeFocus(input.value)) input.value.focus();
    });
    return () => h("div", { "data-uid": props.uid }, [h("textarea", { ref: input, "data-tile": props.uid })]);
  },
});

const Grid = defineComponent({
  setup() {
    const state = computed((): GridState => ({ page: 0, sortMode: "auto", cells: cells.value, expanded: null, nextUid: 5 }));
    const ordered = computed(() => order.value.flatMap((uid) => cells.value.filter((cell) => cell.uid === uid)));
    const shown = computed(() => ordered.value.slice(0, PAGE_SIZE));
    // GridView's order: the sort guard, then the close notice.
    useSortReorderFocus(state, shown, ref(null), ref(null), ref(false));
    useCellCloseNotice(
      { state, ordered, shown, reorderable: ref(false), answered: () => {} },
      (cell) => (cells.value = cells.value.filter((c) => c.uid !== cell.uid)),
    );
    return () =>
      h(
        "div",
        shown.value.map((cell) => h(Tile, { key: cell.uid, uid: cell.uid, waiting: cell.remoteHost !== undefined })),
      );
  },
});

const settle = async (): Promise<void> => {
  await nextTick();
  await nextTick();
};
const focusedTile = (): string | null => document.activeElement?.getAttribute("data-tile") ?? null;

describe("a sort that brings a marked cell on screen with another", () => {
  afterEach(() => {
    cells.value = [0, 1, 2, 3, 4].map(cellOf);
    order.value = [0, 1, 2, 3, 4];
    releaseHeldUntilAttach(() => false);
  });

  it("drops the marked one, and neither entrant takes the keyboard", async () => {
    const w = mount(Grid, { attachTo: document.body });
    await settle();
    const typing = document.querySelector('[data-tile="0"]');
    if (typing instanceof HTMLElement) typing.focus();
    expect(focusedTile()).toBe("0");
    pubsub.handlers.get("cell-close")?.({ sessionId: CLOSED });
    await settle();
    order.value = [3, 4, 0, 1, 2];
    await settle();

    expect(cells.value.map((c) => c.uid)).not.toContain(3);
    expect([...document.querySelectorAll("[data-tile]")].map((el) => el.getAttribute("data-tile"))).toEqual(["4", "0", "1"]);
    expect(focusedTile()).toBe("0");
    w.unmount();
  });

  // Its terminal mounts after the patch, so the hold for the patch alone would let it take the keyboard (#4216).
  it("holds a remote cell that moves up into the gap until its terminal attaches", async () => {
    cells.value = cells.value.map((cell) => (cell.uid === 3 ? { ...cell, remoteHost: "far" } : cell));
    const w = mount(Grid, { attachTo: document.body });
    await settle();
    announceClosedSlot(cellSlotKey("cell-0"));
    await settle();
    expect([...document.querySelectorAll("[data-tile]")].map((el) => el.getAttribute("data-tile"))).toEqual(["1", "2", "3"]);
    expect(isHeldUntilAttach(3)).toBe(true);
    announceClosedSlot(cellSlotKey("cell-1"));
    await settle();
    expect(isHeldUntilAttach(4)).toBe(false);
    w.unmount();
  });
});

// Left there with the mark of an opening, it would open the session again as it is next shown (#4216).
it.each([true, false])("leaves a cell before the screen as one that goes on with its session, opened by the user or not: %s", (opened) => {
  const state = ref<GridState>({
    cells: [{ ...cellOf(0), ...(opened ? { opened } : {}) }, cellOf(1)],
    expanded: null,
    page: 1,
    nextUid: 2,
    sortMode: "manual",
  });
  const [drop, answered] = [vi.fn(), vi.fn()];
  const Host = defineComponent({
    setup() {
      const ordered = computed(() => state.value.cells);
      useCellCloseNotice({ state, ordered, shown: computed(() => ordered.value.slice(1)), reorderable: ref(true), answered }, drop);
      return () => null;
    },
  });
  const w = mount(Host);
  announceClosedSlot(cellSlotKey("cell-0"));
  expect(drop).not.toHaveBeenCalled();
  expect(answered.mock.calls).toEqual(opened ? [[state.value.cells[0]]] : []);
  w.unmount();
});

// Enlarged, a closed cell hands the place to its neighbour, which is on the page already: it does not attach (#4216).
it.each([
  { goes: 0, expanded: 0, then: 1, keyboard: false },
  { goes: 0, expanded: 1, then: 1, keyboard: true },
])("keeps the keyboard from a neighbour enlarged by the drop alone: $expanded enlarged, $goes goes", async ({ goes, expanded, then, keyboard }) => {
  const state = ref<GridState>({ cells: [cellOf(0), cellOf(1)], expanded, page: 0, nextUid: 2, sortMode: "manual" });
  const Host = defineComponent({
    setup() {
      const ordered = computed(() => state.value.cells);
      useCellCloseNotice({ state, ordered, shown: ordered, reorderable: ref(true), answered: () => {} }, (cell) => {
        state.value = closeCell(state.value, cell.uid, [0, 1]);
      });
      return () => null;
    },
  });
  const w = mount(Host);
  const tile = document.createElement("div");
  tile.dataset.uid = String(then);
  announceClosedSlot(cellSlotKey(`cell-${goes}`));
  expect(state.value.expanded).toBe(then);
  expect(enlargedMayTakeFocus(tile)).toBe(keyboard);
  await settle();
  // The user enlarges it later.
  expect(enlargedMayTakeFocus(tile)).toBe(true);
  expect(enlargedMayTakeFocus(undefined)).toBe(true);
  expect(enlargedMayTakeFocus(document.createElement("div"))).toBe(true);
  w.unmount();
});
