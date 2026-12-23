// #4072 with a real Vue patch: the focused tile is MOVED (which blurs it) and an entrant mounts in the
// same flush. The tile stands in for a terminal: on mount it focuses itself unless told not to, the
// line attach() runs.
import { describe, it, expect, afterEach, vi } from "vitest";
import { computed, defineComponent, h, nextTick, onMounted, ref, watch, type Ref } from "vue";
import { mount } from "@vue/test-utils";
import { useSortReorderFocus } from "../../../src/composables/useSortReorderFocus";
import { cellSlotKey } from "../../../src/components/cellSlotKey";
import { takeAttachFocusHold } from "../../../src/composables/useTerminalConnections";
import { attachMayTakeFocus } from "../../../src/composables/sortEntrantFocus";
import { afterBlurUnlessRefocused } from "../../../src/composables/afterBlurUnlessRefocused";
import { collectionTerminalClaim } from "../../../src/composables/collectionTerminalClaim";
import type { Cell, GridState } from "../../../src/components/gridTabs";
import type { ConfiguredHosts } from "../../../src/components/remoteHostStatus";

// The page's one list of configured remote hosts, held here so a spec decides when it answers.
const hostList = vi.hoisted((): { configured: Ref<ConfiguredHosts> | null } => ({ configured: null }));
vi.mock("../../../src/composables/configuredRemoteHosts", async () => {
  const { ref: vueRef } = await import("vue");
  const configured = vueRef<ConfiguredHosts>({ state: "loading" });
  hostList.configured = configured;
  return { configuredRemoteHosts: () => configured };
});
const hostPresent = (): boolean => {
  const configured = hostList.configured?.value;
  return configured?.state === "failed" || (configured?.state === "known" && configured.ids.includes("far"));
};
const answerHostList = (state: ConfiguredHosts): void => {
  if (hostList.configured) hostList.configured.value = state;
};

// The terminal: on mount it focuses itself unless told not to, the line attach() runs.
const TerminalDouble = defineComponent({
  props: { id: { type: String, required: true } },
  setup(props) {
    const input = ref<HTMLTextAreaElement | null>(null);
    onMounted(() => {
      if (!takeAttachFocusHold(cellSlotKey(props.id)) && input.value && attachMayTakeFocus(input.value)) input.value.focus();
    });
    // The memo editor's handler: a blur counts as leaving only if focus did not come back after the patch.
    const onBlur = (): void => afterBlurUnlessRefocused(input.value, () => leftAfterBlur.push(props.id));
    return () => h("textarea", { ref: input, "data-id": props.id, onBlur });
  },
});

const Tile = defineComponent({
  props: { id: { type: String, required: true } },
  setup(props) {
    // A command cell reports "working" from its setup, which can reorder the grid again mid-flush.
    if (reorderInSetupOf.value?.id === props.id) order.value = reorderInSetupOf.value.order;
    // A remote cell's gate renders a terminal only once the list names its host ("gone" is a notice).
    const gated = () => props.id === formOnly.value || (props.id === remoteCell.value && !hostPresent());
    // The grid puts data-uid on each tile; attach finds its cell by it.
    return () => h("div", { "data-uid": IDS.indexOf(props.id) }, gated() ? [] : [h(TerminalDouble, { id: props.id })]);
  },
});

const PAGE_SIZE = 2;
const IDS = ["a", "b", "c", "d"];
const order = ref<string[]>([]);
const zoomed = ref<number | null>(null);
const leftAfterBlur: string[] = [];
// A browser blurs a focused element its tile's DOM move detaches; jsdom does not, so the spec does it.
const blurDuringPatch = ref(false);
const remoteCell = ref<string | null>(null);
// A local cell still showing its launch form: no terminal until the user starts one.
const formOnly = ref<string | null>(null);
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
  ...(id === remoteCell.value ? { remoteHost: "far" } : {}),
});
const tileKey = (id: string): string => (id === startedInPlace.value ? `${id}:started` : id);
const page = ref(0);
const selectedUid = ref<number | null>(null);
// A focus the same patch makes on purpose, as a retried terminal's connectKey watcher does.
const focusDuringPatch = ref<string | null>(null);
let keepKeyboardInFront = (): void => {};
const Grid = defineComponent({
  setup() {
    const state = computed((): GridState => ({ page: page.value, sortMode: "auto", cells: IDS.map(cell), expanded: null, nextUid: IDS.length }));
    const shown = computed(() => order.value.slice(page.value * PAGE_SIZE, page.value * PAGE_SIZE + PAGE_SIZE).map(cell));
    keepKeyboardInFront = useSortReorderFocus(state, shown, selectedUid, zoomed, ref(true));
    watch(order, () => blurDuringPatch.value && document.activeElement instanceof HTMLElement && document.activeElement.blur(), { flush: "pre" });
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
    remoteCell.value = null;
    formOnly.value = null;
    zoomed.value = null;
    blurDuringPatch.value = false;
    leftAfterBlur.length = 0;
    answerHostList({ state: "loading" });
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

  // #4097: a remote cell's terminal mounts once the host list answers, after the patch has settled.
  describe("a remote entrant waiting for the host list", () => {
    const tileHost = (id: string): HTMLElement => {
      const host = document.createElement("div");
      document.querySelector(`[data-uid="${IDS.indexOf(id)}"]`)?.appendChild(host);
      return host;
    };

    it("does not take the keyboard when its terminal arrives later", async () => {
      const w = await mounted(["a", "b", "c", "d"]);
      remoteCell.value = "c";
      focusTile("b");
      order.value = ["c", "b", "a", "d"];
      await settle();
      answerHostList({ state: "known", ids: ["far"] });
      await settle();
      expect(document.querySelector('[data-id="c"]')).not.toBeNull();
      expect(focusedId()).toBe("b");
      w.unmount();
    });

    it("is used up by that first attach, so a later remount focuses", async () => {
      const w = await mounted(["a", "b", "c", "d"]);
      remoteCell.value = "c";
      focusTile("b");
      order.value = ["c", "b", "a", "d"];
      await settle();
      answerHostList({ state: "known", ids: ["far"] });
      await settle();
      startedInPlace.value = "c";
      await settle();
      expect(focusedId()).toBe("c");
      w.unmount();
    });

    // The page turn mounts a terminal that takes the keyboard first, so the late one finds it in use.
    it("does not take the keyboard from what a page turn focused", async () => {
      const w = await mounted(["a", "b", "c", "d"]);
      remoteCell.value = "c";
      focusTile("b");
      order.value = ["c", "b", "a", "d"];
      await settle();
      order.value = ["b", "a", "c", "d"];
      await settle();
      page.value = 1;
      await settle();
      answerHostList({ state: "known", ids: ["far"] });
      await settle();
      expect(document.querySelector('[data-id="c"]')).not.toBeNull();
      expect(focusedId()).not.toBe("c");
      w.unmount();
    });

    it("is not released by selecting the cell", async () => {
      const w = await mounted(["a", "b", "c", "d"]);
      remoteCell.value = "c";
      focusTile("b");
      order.value = ["c", "b", "a", "d"];
      await settle();
      selectedUid.value = IDS.indexOf("c");
      await settle();
      answerHostList({ state: "known", ids: ["far"] });
      await settle();
      expect(focusedId()).toBe("b");
      w.unmount();
    });

    it("is not released by enlarging another cell", async () => {
      const w = await mounted(["a", "b", "c", "d"]);
      remoteCell.value = "c";
      focusTile("b");
      order.value = ["c", "b", "a", "d"];
      await settle();
      zoomed.value = IDS.indexOf("b");
      await settle();
      answerHostList({ state: "known", ids: ["far"] });
      await settle();
      expect(focusedId()).toBe("b");
      w.unmount();
    });

    // #4097, as decided: the late terminal takes the keyboard only when nothing else has it.
    it("does not take the keyboard even when its cell is enlarged, while another element has it", async () => {
      const w = await mounted(["a", "b", "c", "d"]);
      remoteCell.value = "c";
      focusTile("b");
      order.value = ["c", "b", "a", "d"];
      await settle();
      zoomed.value = IDS.indexOf("c");
      await settle();
      answerHostList({ state: "known", ids: ["far"] });
      await settle();
      expect(focusedId()).toBe("b");
      w.unmount();
    });

    // The cell's own note editor sits outside the gate, so it can have the keyboard while it waits.
    it("leaves the keyboard in an editor inside its own tile", async () => {
      const w = await mounted(["a", "b", "c", "d"]);
      remoteCell.value = "c";
      focusTile("b");
      order.value = ["c", "b", "a", "d"];
      await settle();
      const note = document.createElement("input");
      document.querySelector(`[data-uid="${IDS.indexOf("c")}"]`)?.appendChild(note);
      note.focus();
      answerHostList({ state: "known", ids: ["far"] });
      await settle();
      expect(document.activeElement).toBe(note);
      w.unmount();
    });

    it("takes the keyboard when nothing has it, and is used up doing so", async () => {
      const w = await mounted(["a", "b", "c", "d"]);
      remoteCell.value = "c";
      focusTile("b");
      order.value = ["c", "b", "a", "d"];
      await settle();
      const active = document.activeElement;
      if (active instanceof HTMLElement) active.blur();
      answerHostList({ state: "known", ids: ["far"] });
      await settle();
      expect(focusedId()).toBe("c");
      focusTile("b");
      startedInPlace.value = "c";
      await settle();
      expect(focusedId()).toBe("c");
      w.unmount();
    });

    // The list answering in the same flush as a second sort that moves the tile being typed in: the
    // move drops focus to the body before the terminal mounts.
    it("does not take the keyboard during a second sort's move", async () => {
      const w = await mounted(["a", "b", "c", "d"]);
      remoteCell.value = "c";
      focusTile("b");
      order.value = ["c", "b", "a", "d"];
      await settle();
      leftAfterBlur.length = 0;
      blurDuringPatch.value = true;
      order.value = ["b", "c", "a", "d"];
      answerHostList({ state: "known", ids: ["far"] });
      await settle();
      await settle();
      expect(focusedId()).toBe("b");
      expect(leftAfterBlur).toEqual([]);
      expect(document.querySelector('textarea[data-id="c"]')).not.toBeNull();
      startedInPlace.value = "c";
      await settle();
      expect(focusedId()).toBe("c");
      w.unmount();
    });

    it("takes the keyboard during a second sort when nothing had it", async () => {
      const w = await mounted(["a", "b", "c", "d"]);
      remoteCell.value = "c";
      focusTile("b");
      order.value = ["c", "b", "a", "d"];
      await settle();
      const active = document.activeElement;
      if (active instanceof HTMLElement) active.blur();
      order.value = ["b", "c", "a", "d"];
      answerHostList({ state: "known", ids: ["far"] });
      await settle();
      await settle();
      expect(focusedId()).toBe("c");
      w.unmount();
    });

    it("is released when the host list says the host is gone", async () => {
      const w = await mounted(["a", "b", "c", "d"]);
      remoteCell.value = "c";
      focusTile("b");
      order.value = ["c", "b", "a", "d"];
      await settle();
      answerHostList({ state: "known", ids: [] });
      await settle();
      expect(attachMayTakeFocus(tileHost("c"))).toBe(true);
      w.unmount();
    });

    it("keeps the hold while the list answers that the host is present", async () => {
      const w = await mounted(["a", "b", "c", "d"]);
      remoteCell.value = "c";
      formOnly.value = "c";
      focusTile("b");
      order.value = ["c", "b", "a", "d"];
      await settle();
      answerHostList({ state: "known", ids: ["far"] });
      await settle();
      expect(attachMayTakeFocus(tileHost("c"))).toBe(false);
      w.unmount();
    });

    // A status update replaces the grid state without changing the screen: not the user acting.
    it("survives a status update that changes nothing on screen", async () => {
      const w = await mounted(["a", "b", "c", "d"]);
      remoteCell.value = "c";
      focusTile("b");
      order.value = ["c", "b", "a", "d"];
      await settle();
      acknowledged.value = "a";
      await settle();
      answerHostList({ state: "known", ids: ["far"] });
      await settle();
      expect(focusedId()).toBe("b");
      w.unmount();
    });

    // Only a remote cell waits for the host list; a local form started later is the user's own start.
    it("does not hold a local entrant past the patch, even one with no terminal yet", async () => {
      const w = await mounted(["a", "b", "c", "d"]);
      formOnly.value = "c";
      focusTile("b");
      order.value = ["c", "b", "a", "d"];
      await settle();
      formOnly.value = null;
      startedInPlace.value = "c";
      await settle();
      expect(focusedId()).toBe("c");
      w.unmount();
    });

    it("leaves a local entrant to the patch only", async () => {
      const w = await mounted(["a", "b", "c", "d"]);
      focusTile("b");
      order.value = ["c", "b", "a", "d"];
      await settle();
      expect(attachMayTakeFocus(tileHost("c"))).toBe(true);
      w.unmount();
    });
  });

  // #4097: the memo editor acts on its blur after the patch, by which time the give-back has run.
  it("does not count the blur a sort's move causes as the user leaving", async () => {
    const w = await mounted(["a", "b", "c", "d"]);
    focusTile("a");
    await settle();
    leftAfterBlur.length = 0;
    blurDuringPatch.value = true;
    order.value = ["b", "a", "c", "d"];
    await settle();
    await settle();
    expect(focusedId()).toBe("a");
    expect(leftAfterBlur).toEqual([]);
    w.unmount();
  });

  it("counts a blur that stays away as leaving", async () => {
    const w = await mounted(["a", "b", "c", "d"]);
    focusTile("a");
    await settle();
    leftAfterBlur.length = 0;
    blurDuringPatch.value = true;
    order.value = ["c", "d", "b", "a"];
    await settle();
    await settle();
    expect(leftAfterBlur).toEqual(["a"]);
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

  // The page turn stands in for a cell placed on the next page. The button pressed in front is disabled by then, so
  // nothing has focus.
  describe("for a change made under a screen in front of the grid", () => {
    const turnedUnder = async (remote: string | null, reorder: { id: string; order: string[] } | null = null) => {
      const w = await mounted(["a", "b", "c", "d"]);
      remoteCell.value = remote;
      reorderInSetupOf.value = reorder;
      selectedUid.value = IDS.indexOf("a");
      page.value = 1;
      keepKeyboardInFront();
      await settle();
      return w;
    };

    it("lets no terminal take the keyboard, and drops the selection that left the page", async () => {
      const w = await turnedUnder(null);
      expect(document.querySelector('[data-id="c"]')).not.toBeNull();
      expect(focusedId()).toBeNull();
      expect(selectedUid.value).toBeNull();
      w.unmount();
    });

    it.each([
      { name: "of the page turned to", remote: "c", reorder: null },
      { name: "that the same patch moves onto the page", remote: "b", reorder: { id: "c", order: ["a", "c", "b", "d"] } },
    ])("holds that for a remote terminal that arrives once its host is known: one $name", async ({ remote, reorder }) => {
      const w = await turnedUnder(remote, reorder);
      expect(document.querySelector(`[data-id="${remote}"]`)).toBeNull();
      answerHostList({ state: "known", ids: ["far"] });
      await settle();
      expect(document.querySelector(`[data-id="${remote}"]`)).not.toBeNull();
      expect(focusedId()).toBeNull();
      w.unmount();
    });
  });
});
