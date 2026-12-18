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

// What the grid counts in focusSoon: every move to a named cell, the link's own included.
const moves = { count: 0 };

let wrapper: VueWrapper | null = null;
const mountGrid = (jump: (uid: number) => void, alsoInSetup: () => void = () => {}): void => {
  const Grid = defineComponent({
    setup() {
      useGridDeepLink(
        grid,
        () => shownOrder.value,
        jump,
        () => moves.count,
      );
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
  const start = async (): Promise<void> => {
    grid.value = { cells: many, expanded: null, page: 0, nextUid: many.length, sortMode: "auto" };
    shownOrder.value = many.map((cell) => cell.uid);
    await router.push(`/terminals?session=local-${last}`);
    mountGrid((uid) => {
      moves.count += 1;
      grid.value = jumpTo(grid.value, uid, shownOrder.value);
    });
    await flushPromises();
    expect(grid.value.page).toBe(1);
  };
  const reorderLastFirst = async (): Promise<void> => {
    shownOrder.value = [last, ...shownOrder.value.filter((uid) => uid !== last)];
    await flushPromises();
  };

  it("brings back the page when a reorder carries the cell off it", async () => {
    await start();
    await reorderLastFirst();
    expect(grid.value.page).toBe(0);
  });
  it("stops once the user pages", async () => {
    await start();
    grid.value = { ...grid.value, page: 0 };
    await flushPromises();
    shownOrder.value = [...shownOrder.value.filter((uid) => uid !== last), last];
    await flushPromises();
    expect(grid.value.page).toBe(0);
  });
  it("stops once the user moves to another cell, even on the same page", async () => {
    await start();
    moves.count += 1;
    await reorderLastFirst();
    expect(grid.value.page).toBe(1);
  });
  it("stops once the user enlarges a cell", async () => {
    await start();
    grid.value = { ...grid.value, expanded: 0 };
    await flushPromises();
    grid.value = { ...grid.value, expanded: null };
    await reorderLastFirst();
    expect(grid.value.page).toBe(1);
  });
});
