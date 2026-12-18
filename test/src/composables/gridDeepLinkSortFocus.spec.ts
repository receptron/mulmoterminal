// A linked cell followed through a sort keeps the keyboard (#4123): the page following turns is the sort's,
// so the tiles it brings on screen mount without taking focus, as for any other sort (#4072).
import { describe, it, expect, afterEach } from "vitest";
import { computed, defineComponent, h, onMounted, ref } from "vue";
import { mount, flushPromises, type VueWrapper } from "@vue/test-utils";
import { router } from "../../../src/router";
import { useGridDeepLink } from "../../../src/composables/useGridDeepLink";
import { useSortReorderFocus } from "../../../src/composables/useSortReorderFocus";
import { attachMayTakeFocus } from "../../../src/composables/sortEntrantFocus";
import { jumpTo, PAGE_SIZE, type Cell, type GridState } from "../../../src/components/gridTabs";

// One more cell than a page holds, so the last is alone on page 1.
const cells: Cell[] = Array.from({ length: PAGE_SIZE + 1 }, (_, uid) => ({ id: `c${uid}`, uid, session: `s-${uid}`, cwd: null }));
const last = cells.length - 1;

// The terminal: on mount it focuses itself unless told not to, the line attach() runs.
const TerminalDouble = defineComponent({
  props: { uid: { type: Number, required: true } },
  setup(props) {
    const input = ref<HTMLTextAreaElement | null>(null);
    onMounted(() => {
      if (input.value && attachMayTakeFocus(input.value)) input.value.focus();
    });
    return () => h("textarea", { ref: input, "data-terminal": props.uid });
  },
});

const order = ref<number[]>([]);
const grid = ref<GridState>({ cells, expanded: null, page: 0, nextUid: cells.length, sortMode: "auto" });
let wrapper: VueWrapper | null = null;
const mountGrid = (sortGuardHearsTheLink: boolean): void => {
  const Grid = defineComponent({
    setup() {
      grid.value = { cells, expanded: null, page: 0, nextUid: cells.length, sortMode: "auto" };
      const state = grid;
      const shown = computed(() => order.value.slice(state.value.page * PAGE_SIZE, (state.value.page + 1) * PAGE_SIZE));
      const jump = (uid: number): void => {
        state.value = jumpTo(state.value, uid, order.value);
      };
      const { pageTurnedByLink } = useGridDeepLink(state, () => order.value, jump);
      const displayCells = computed(() => shown.value.map((uid) => cells[uid]));
      useSortReorderFocus(state, displayCells, ref(null), ref(null), ref(false), sortGuardHearsTheLink ? pageTurnedByLink : undefined);
      return () =>
        h(
          "div",
          shown.value.map((uid) => h("div", { key: uid, "data-uid": uid }, [h(TerminalDouble, { uid })])),
        );
    },
  });
  wrapper = mount(Grid, { attachTo: document.body });
};
const focusedTerminal = (): string | null => document.activeElement?.getAttribute("data-terminal") ?? null;

afterEach(async () => {
  wrapper?.unmount();
  wrapper = null;
  await router.replace("/terminals");
});

describe("following a linked cell through a sort", () => {
  const linkThenSortItFirst = async (sortGuardHearsTheLink: boolean): Promise<void> => {
    order.value = cells.map((cell) => cell.uid);
    await router.push(`/terminals?session=s-${last}`);
    mountGrid(sortGuardHearsTheLink);
    await flushPromises();
    expect(focusedTerminal()).toBe(String(last));
    order.value = [last, ...order.value.filter((uid) => uid !== last)];
    await flushPromises();
    expect(wrapper?.findAll("[data-uid]")).toHaveLength(PAGE_SIZE);
  };

  it("leaves the keyboard on the linked terminal while the cells around it mount", async () => {
    await linkThenSortItFirst(true);
    expect(focusedTerminal()).toBe(String(last));
  });

  // Only the patch following turned the page in is the sort's: a page the user turns afterwards is theirs.
  it("lets the user's own page turn afterwards behave as one, its terminal taking the keyboard", async () => {
    await linkThenSortItFirst(true);
    grid.value = { ...grid.value, page: 1 };
    await flushPromises();
    expect(focusedTerminal()).toBe(String(order.value[PAGE_SIZE]));
  });

  // The guard against the spec itself: without the link's word, an entrant takes the keyboard.
  it("loses it to an entrant when the guard is not told the page turn was the link's", async () => {
    await linkThenSortItFirst(false);
    expect(focusedTerminal()).not.toBe(String(last));
  });
});
