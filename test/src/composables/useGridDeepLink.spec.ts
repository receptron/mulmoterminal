// The link is acted on once and taken out of the URL without a history entry (#4123).
import { describe, it, expect, vi, afterEach } from "vitest";
import { defineComponent, h, ref, watch } from "vue";
import { mount, flushPromises, type VueWrapper } from "@vue/test-utils";
import { router } from "../../../src/router";
import { gridDeepLinkMissed, useGridDeepLink } from "../../../src/composables/useGridDeepLink";
import { jumpTo, PAGE_SIZE, type Cell, type GridState } from "../../../src/components/gridTabs";

const local = (uid: number): Cell => ({ id: `l${uid}`, uid, session: `local-${uid}`, cwd: null });
const remote = (uid: number, host: string): Cell => ({ id: `r${uid}`, uid, session: `${host}-${uid}`, cwd: null, remoteHost: host });

// Two cells on host "wsl", and the order shown puts uid 3 before uid 2.
const cells = [local(1), remote(2, "wsl"), remote(3, "wsl")];
const grid = ref<GridState>({ cells, expanded: null, page: 0, nextUid: 4, sortMode: "manual" });
const shownOrder = ref<number[]>([1, 3, 2]);

let wrapper: VueWrapper | null = null;
const mountGrid = (jump: (uid: number) => void, alsoInSetup: () => void = () => {}): void => {
  const Grid = defineComponent({
    setup() {
      useGridDeepLink(grid, () => shownOrder.value, jump);
      alsoInSetup();
      return () => h("div");
    },
  });
  wrapper = mount(Grid);
};

afterEach(async () => {
  wrapper?.unmount();
  wrapper = null;
  vi.useRealTimers();
  grid.value = { cells, expanded: null, page: 0, nextUid: 4, sortMode: "manual" };
  shownOrder.value = [1, 3, 2];
  await router.replace("/terminals");
});

describe("useGridDeepLink", () => {
  it("goes to the cell, and replaces the URL with the rest of its query", async () => {
    await router.push("/terminals?host=wsl&session=wsl-2&cwd=%2Fp");
    const before = window.history.length;
    const jump = vi.fn();
    mountGrid(jump);
    await flushPromises();
    expect(jump).toHaveBeenCalledExactlyOnceWith(2);
    expect(router.currentRoute.value.name).toBe("terminals");
    expect(router.currentRoute.value.query).toEqual({ cwd: "/p" });
    expect(window.history).toHaveLength(before);
    expect(gridDeepLinkMissed.value).toBe(false);
  });

  it("takes a host's first cell in the order shown, not the order stored", async () => {
    await router.push("/terminals?host=wsl");
    const jump = vi.fn();
    mountGrid(jump);
    await flushPromises();
    expect(jump).toHaveBeenCalledExactlyOnceWith(3);
  });

  it("acts on a link that arrives while the grid is already mounted", async () => {
    const jump = vi.fn();
    mountGrid(jump);
    await flushPromises();
    expect(jump).not.toHaveBeenCalled();
    await router.push("/terminals?session=local-1");
    await flushPromises();
    expect(jump).toHaveBeenCalledExactlyOnceWith(1);
    expect(router.currentRoute.value.query).toEqual({});
  });

  it("jumps after a pre-flush watcher on the same route change, so a view restored there does not undo it", async () => {
    const calls: string[] = [];
    mountGrid(
      () => calls.push("jump"),
      () =>
        watch(
          () => router.currentRoute.value,
          () => calls.push("restore"),
        ),
    );
    await flushPromises();
    await router.push("/terminals?session=local-1");
    await flushPromises();
    expect(calls.slice(0, 2)).toEqual(["restore", "jump"]);
  });

  it("opens nothing for a cell it does not hold, says so, and the note goes after a while", async () => {
    vi.useFakeTimers();
    await router.push("/terminals?host=lx&session=wsl-2");
    const jump = vi.fn();
    mountGrid(jump);
    await flushPromises();
    expect(jump).not.toHaveBeenCalled();
    expect(gridDeepLinkMissed.value).toBe(true);
    expect(router.currentRoute.value.query).toEqual({});
    vi.runAllTimers();
    expect(gridDeepLinkMissed.value).toBe(false);
  });

  it("takes the note down at once for a link that hits, or for another screen", async () => {
    mountGrid(vi.fn());
    await router.push("/terminals?session=gone");
    await flushPromises();
    expect(gridDeepLinkMissed.value).toBe(true);
    await router.push("/terminals?session=local-1");
    await flushPromises();
    expect(gridDeepLinkMissed.value).toBe(false);
    await router.push("/terminals?session=gone");
    await flushPromises();
    expect(gridDeepLinkMissed.value).toBe(true);
    await router.push("/files");
    await flushPromises();
    expect(gridDeepLinkMissed.value).toBe(false);
  });

  it("leaves a grid URL without the keys alone", async () => {
    await router.push("/terminals?cwd=%2Fp");
    const replace = vi.spyOn(router, "replace");
    const jump = vi.fn();
    mountGrid(jump);
    await flushPromises();
    expect(jump).not.toHaveBeenCalled();
    expect(replace).not.toHaveBeenCalled();
    expect(gridDeepLinkMissed.value).toBe(false);
    replace.mockRestore();
  });

  it("does not act on the keys on another screen", async () => {
    await router.push("/files?host=wsl&session=wsl-2");
    const jump = vi.fn();
    mountGrid(jump);
    await flushPromises();
    expect(jump).not.toHaveBeenCalled();
    expect(router.currentRoute.value.query).toEqual({ host: "wsl", session: "wsl-2" });
  });
});

describe("following the linked cell while the order settles", () => {
  const many = Array.from({ length: PAGE_SIZE + 2 }, (_, uid) => local(uid));
  const last = many.length - 1;
  const start = async (sortMode: GridState["sortMode"] = "auto"): Promise<void> => {
    grid.value = { cells: many, expanded: null, page: 0, nextUid: many.length, sortMode };
    shownOrder.value = many.map((cell) => cell.uid);
    await router.push(`/terminals?session=local-${last}`);
    mountGrid((uid) => (grid.value = jumpTo(grid.value, uid, shownOrder.value)));
    await flushPromises();
    expect(grid.value.page).toBe(1);
  };
  const reorderLastFirst = async (): Promise<void> => {
    shownOrder.value = [last, ...shownOrder.value.filter((uid) => uid !== last)];
    await flushPromises();
  };

  it("brings back the page when a sort carries the cell off it", async () => {
    await start();
    await reorderLastFirst();
    expect(grid.value.page).toBe(0);
  });
  it("does not follow in the manual order, which only the user changes", async () => {
    await start("manual");
    await reorderLastFirst();
    expect(grid.value.page).toBe(1);
  });
  // Spelled out rather than imported, so dropping one from the production list turns this red.
  const INPUT = ["pointerdown", "keydown", "wheel", "click", "dragenter", "drop", "paste", "input"];
  it("stops on each kind of input alone: a press, a key, a scroll, a click, a drag in, a drop, a paste, typed text", async () => {
    for (const type of INPUT) {
      await start();
      document.body.dispatchEvent(new Event(type, { bubbles: true }));
      await reorderLastFirst();
      expect(grid.value.page).toBe(1);
      wrapper?.unmount();
      wrapper = null;
    }
  });
  it("hears a key the grid's own shortcuts stop at the window, such as a focus-next", async () => {
    const shortcut = (event: Event): void => event.stopPropagation();
    window.addEventListener("keydown", shortcut, true);
    try {
      await start();
      document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "F6", bubbles: true }));
      await reorderLastFirst();
      expect(grid.value.page).toBe(1);
    } finally {
      window.removeEventListener("keydown", shortcut, true);
    }
  });
  it("stops while a frame is in the page, whose input this window never hears", async () => {
    await start();
    const preview = document.body.appendChild(document.createElement("iframe"));
    try {
      await reorderLastFirst();
      expect(grid.value.page).toBe(1);
      preview.remove();
      shownOrder.value = [shownOrder.value[0], ...shownOrder.value.slice(2), shownOrder.value[1]];
      await flushPromises();
      expect(grid.value.page).toBe(1);
    } finally {
      preview.remove();
    }
  });
  it("stops once another screen opens over the grid, which sends no input (the browser's Back)", async () => {
    await start();
    await router.push("/files");
    await reorderLastFirst();
    expect(grid.value.page).toBe(1);
    await router.push("/terminals");
    // Another reorder that a live follow would answer by turning back to the cell's page 0.
    shownOrder.value = [shownOrder.value[0], ...shownOrder.value.slice(2), shownOrder.value[1]];
    await flushPromises();
    expect(grid.value.page).toBe(1);
  });
  it("stops when a cell is launched into the grid, though nobody paged", async () => {
    await start();
    grid.value = { ...grid.value, cells: [local(50), ...grid.value.cells], nextUid: 51 };
    shownOrder.value = [50, ...shownOrder.value];
    await flushPromises();
    expect(grid.value.page).toBe(1);
  });
  it("stops once the user pages", async () => {
    await start();
    grid.value = { ...grid.value, page: 0 };
    await flushPromises();
    shownOrder.value = [...shownOrder.value.filter((uid) => uid !== last), last];
    await flushPromises();
    expect(grid.value.page).toBe(0);
  });
  it("stops once the user enlarges a cell", async () => {
    await start();
    grid.value = { ...grid.value, expanded: 0 };
    await flushPromises();
    grid.value = { ...grid.value, expanded: null };
    await reorderLastFirst();
    expect(grid.value.page).toBe(1);
  });
  it("stops listening for input once the grid is gone", async () => {
    await start();
    const remove = vi.spyOn(window, "removeEventListener");
    wrapper?.unmount();
    wrapper = null;
    expect(remove.mock.calls.map(([type, , capture]) => [type, capture])).toEqual(
      expect.arrayContaining([
        ["pointerdown", true],
        ["keydown", true],
        ["wheel", true],
        ["click", true],
        ["dragenter", true],
        ["drop", true],
        ["paste", true],
        ["input", true],
      ]),
    );
    remove.mockRestore();
  });
});
