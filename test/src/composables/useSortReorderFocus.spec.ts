// #4072 with a real Vue patch: the focused tile is MOVED (which blurs it) and an entrant mounts in the
// same flush. The tile stands in for a terminal: on mount it focuses itself unless held, the line
// attach() runs.
import { describe, it, expect, afterEach } from "vitest";
import { defineComponent, h, nextTick, onMounted, ref } from "vue";
import { mount } from "@vue/test-utils";
import { useSortReorderFocus } from "../../../src/composables/useSortReorderFocus";
import { cellSlotKey } from "../../../src/components/cellSlotKey";
import { holdFocusOnNextAttach, takeAttachFocusHold } from "../../../src/composables/useTerminalConnections";

const Tile = defineComponent({
  props: { id: { type: String, required: true } },
  setup(props) {
    const input = ref<HTMLTextAreaElement | null>(null);
    // "d" shows a launch form, not a terminal: nothing attaches, so nothing consumes its hold.
    onMounted(() => {
      if (props.id !== "d" && !takeAttachFocusHold(cellSlotKey(props.id))) input.value?.focus();
    });
    return () => h("textarea", { ref: input, "data-id": props.id });
  },
});

const PAGE_SIZE = 2;
const order = ref<string[]>([]);
const page = ref(0);
const Grid = defineComponent({
  setup() {
    const shown = () => order.value.slice(page.value * PAGE_SIZE, page.value * PAGE_SIZE + PAGE_SIZE);
    useSortReorderFocus(() => ({ page: page.value, zoomed: false, sortMode: "auto", claimedSession: null, cellIds: ["a", "b", "c", "d"], shownIds: shown() }));
    return () =>
      h(
        "div",
        shown().map((id) => h(Tile, { key: id, id })),
      );
  },
});

const focusTile = (id: string): void => {
  const tile = document.querySelector(`[data-id="${id}"]`);
  if (tile instanceof HTMLElement) tile.focus();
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
    ["a", "b", "c", "d"].forEach((id) => takeAttachFocusHold(cellSlotKey(id)));
  });

  const mounted = async (initial: string[]) => {
    order.value = initial;
    page.value = 0;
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
    w.unmount();
  });

  it("gives the keyboard to nobody when the tile being typed in leaves the screen", async () => {
    const w = await mounted(["a", "b", "c", "d"]);
    focusTile("b");
    order.value = ["c", "d", "a", "b"];
    await settle();
    expect(focusedId()).toBeNull();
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

  it("clears its own hold after the patch, so a later attach of that cell focuses", async () => {
    const w = await mounted(["a", "b", "c", "d"]);
    focusTile("b");
    order.value = ["d", "b", "a", "c"];
    await settle();
    expect(takeAttachFocusHold(cellSlotKey("d"))).toBe(false);
    w.unmount();
  });

  // A hold set for an unrevealed worker (#4046) belongs to that cell's own first attach.
  it("leaves a hold it did not set", async () => {
    const w = await mounted(["a", "b", "c", "d"]);
    holdFocusOnNextAttach(cellSlotKey("d"));
    focusTile("b");
    order.value = ["d", "b", "a", "c"];
    await settle();
    expect(takeAttachFocusHold(cellSlotKey("d"))).toBe(true);
    w.unmount();
  });
});
