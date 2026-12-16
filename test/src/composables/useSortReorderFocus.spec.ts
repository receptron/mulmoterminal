// #4072 with a real Vue patch: the focused tile is MOVED (which blurs it) and an entrant mounts in the
// same flush. The tile stands in for a terminal: on mount it focuses itself unless told not to, the
// line attach() runs.
import { describe, it, expect, afterEach } from "vitest";
import { computed, defineComponent, h, nextTick, onMounted, ref, watch } from "vue";
import { mount } from "@vue/test-utils";
import { useSortReorderFocus } from "../../../src/composables/useSortReorderFocus";
import { attachMayTakeFocus } from "../../../src/composables/sortEntrantFocus";
import { collectionTerminalClaim } from "../../../src/composables/collectionTerminalClaim";
import type { Cell, GridState } from "../../../src/components/gridTabs";

const Tile = defineComponent({
  props: { id: { type: String, required: true } },
  setup(props) {
    const input = ref<HTMLTextAreaElement | null>(null);
    // A command cell reports "working" from its setup, which can reorder the grid again mid-flush.
    if (reorderInSetupOf.value?.id === props.id) order.value = reorderInSetupOf.value.order;
    onMounted(() => {
      if (input.value && attachMayTakeFocus(input.value)) input.value.focus();
    });
    // The grid puts data-uid on each tile; attach finds its cell by it.
    return () => h("div", { "data-uid": IDS.indexOf(props.id) }, [h("textarea", { ref: input, "data-id": props.id })]);
  },
});

const PAGE_SIZE = 2;
const IDS = ["a", "b", "c", "d"];
const order = ref<string[]>([]);
const reorderInSetupOf = ref<{ id: string; order: string[] } | null>(null);
// A cell started from its own launch form: same id, and it renders a new terminal (see launchInCell).
const startedInPlace = ref<string | null>(null);
// A cell whose session id the server reported late: same id, nothing remounts.
const acknowledged = ref<string | null>(null);
const cell = (id: string): Cell => ({
  uid: IDS.indexOf(id),
  id,
  session: id === acknowledged.value ? "s-late" : null,
  cwd: null,
  ...(id === startedInPlace.value ? { autoStart: true } : {}),
});
const tileKey = (id: string): string => (id === startedInPlace.value ? `${id}:started` : id);
const page = ref(0);
const selectedUid = ref<number | null>(null);
// A focus the same patch makes on purpose, as a retried terminal's connectKey watcher does.
const focusDuringPatch = ref<string | null>(null);
const Grid = defineComponent({
  setup() {
    const state = computed((): GridState => ({ page: page.value, sortMode: "auto", cells: IDS.map(cell), expanded: null, nextUid: IDS.length }));
    const shown = computed(() => order.value.slice(page.value * PAGE_SIZE, page.value * PAGE_SIZE + PAGE_SIZE).map(cell));
    useSortReorderFocus(state, shown, selectedUid, ref(null), ref(true));
    watch(order, () => focusDuringPatch.value && focusTile(focusDuringPatch.value), { flush: "pre" });
    return () =>
      h(
        "div",
        shown.value.map((c) => h(Tile, { key: tileKey(c.id), id: c.id })),
      );
  },
});

const focusTile = (id: string): void => {
  const tile = document.querySelector(`[data-id="${id}"]`);
  if (tile instanceof HTMLElement) tile.focus();
  selectedUid.value = IDS.indexOf(id);
};
// The give-back is queued from inside the flush, so it runs after a nextTick taken before it.
const settle = async (): Promise<void> => {
  await nextTick();
  await nextTick();
};
const focusedId = (): string | null => document.activeElement?.getAttribute("data-id") ?? null;

describe("useSortReorderFocus", () => {
  afterEach(() => {
    document.body.innerHTML = "";
    collectionTerminalClaim.value = null;
  });

  const mounted = async (initial: string[]) => {
    order.value = initial;
    page.value = 0;
    selectedUid.value = null;
    focusDuringPatch.value = null;
    startedInPlace.value = null;
    acknowledged.value = null;
    reorderInSetupOf.value = null;
    const w = mount(Grid, { attachTo: document.body });
    await nextTick();
    return w;
  };

  it("keeps the keyboard in a tile the sort moved, and the entrant does not take it", async () => {
    const w = await mounted(["a", "b", "c", "d"]);
    focusTile("b");
    order.value = ["c", "b", "a", "d"];
    await settle();
    expect(focusedId()).toBe("b");
    expect(selectedUid.value).toBe(IDS.indexOf("b"));
    w.unmount();
  });

  it("gives the keyboard to nobody, and drops the selection, when the tile being typed in leaves the screen", async () => {
    const w = await mounted(["a", "b", "c", "d"]);
    focusTile("b");
    order.value = ["c", "d", "a", "b"];
    await settle();
    expect(focusedId()).toBeNull();
    expect(selectedUid.value).toBeNull();
    w.unmount();
  });

  // Which of the two it lands in is Vue's mount order, unchanged by this.
  it("leaves a page turn to focus what it mounts, as before", async () => {
    const w = await mounted(["a", "b", "c", "d"]);
    focusTile("b");
    page.value = 1;
    await settle();
    expect(["c", "d"]).toContain(focusedId());
    w.unmount();
  });

  // Vue moves only one of two swapped tiles, and a moved tile loses focus; whichever it moved, the
  // keyboard must be back where it was.
  it.each(["a", "b"])("keeps the keyboard in %s when the sort swaps the two tiles on screen", async (id) => {
    const w = await mounted(["a", "b", "c", "d"]);
    focusTile(id);
    order.value = ["b", "a", "c", "d"];
    await settle();
    expect(focusedId()).toBe(id);
    w.unmount();
  });

  it("leaves focus that the same patch moved on purpose", async () => {
    const w = await mounted(["a", "b", "c", "d"]);
    focusTile("b");
    focusDuringPatch.value = "a";
    order.value = ["b", "a", "c", "d"];
    await settle();
    expect(focusedId()).toBe("a");
    w.unmount();
  });

  // A start from a cell's own form is the user's, even when the sort moves the cell for it: only a
  // cell that ENTERS the screen is held.
  it("lets a cell on screen that was started in place take focus when the sort moves it", async () => {
    const w = await mounted(["a", "b", "c", "d"]);
    focusTile("a");
    startedInPlace.value = "b";
    order.value = ["b", "a", "c", "d"];
    await settle();
    expect(focusedId()).toBe("b");
    w.unmount();
  });

  // The session id a fresh start reports later changes the cell, not who asked for the reorder.
  it("holds an entrant when the same patch carries a late session id for another cell", async () => {
    const w = await mounted(["a", "b", "c", "d"]);
    focusTile("b");
    acknowledged.value = "a";
    order.value = ["c", "b", "a", "d"];
    await settle();
    expect(focusedId()).toBe("b");
    w.unmount();
  });

  it("holds an entrant whose own setup reorders the grid again before it mounts", async () => {
    const w = await mounted(["a", "b", "c", "d"]);
    focusTile("b");
    reorderInSetupOf.value = { id: "c", order: ["b", "c", "a", "d"] };
    order.value = ["c", "b", "a", "d"];
    await settle();
    expect(focusedId()).toBe("b");
    w.unmount();
  });

  // Opening a collection tab claims a cell: the user's action, even when it lands with a reorder.
  it("lets an entrant take focus when a collection claim changes in the same patch", async () => {
    const w = await mounted(["a", "b", "c", "d"]);
    focusTile("b");
    collectionTerminalClaim.value = { sessionId: "s-claimed", el: document.createElement("div") };
    order.value = ["c", "b", "a", "d"];
    await settle();
    expect(focusedId()).toBe("c");
    w.unmount();
  });

  it("lets an attach after the patch take focus again", async () => {
    const w = await mounted(["a", "b", "c", "d"]);
    focusTile("b");
    order.value = ["c", "b", "a", "d"];
    await settle();
    const entrant = document.querySelector('[data-id="c"]');
    expect(entrant instanceof HTMLElement && attachMayTakeFocus(entrant)).toBe(true);
    w.unmount();
  });
});
