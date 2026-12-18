// The link is acted on once and taken out of the URL without a history entry (#4123).
import { describe, it, expect, vi, afterEach } from "vitest";
import { defineComponent, h, ref } from "vue";
import { mount, flushPromises, type VueWrapper } from "@vue/test-utils";
import { router } from "../../../src/router";
import { gridDeepLinkMissed, useGridDeepLink } from "../../../src/composables/useGridDeepLink";
import type { Cell, GridState } from "../../../src/components/gridTabs";

const cells: Cell[] = [
  { id: "a", uid: 1, session: "local-1", cwd: null },
  { id: "b", uid: 2, session: "wsl-1", cwd: null, remoteHost: "wsl" },
];

const grid = ref<GridState>({ cells, expanded: null, page: 0, nextUid: 3, sortMode: "manual" });

let wrapper: VueWrapper | null = null;
const mountGrid = (jump: (uid: number) => void): void => {
  const Grid = defineComponent({
    setup() {
      useGridDeepLink(grid, () => [2, 1], jump);
      return () => h("div");
    },
  });
  wrapper = mount(Grid);
};

afterEach(async () => {
  wrapper?.unmount();
  wrapper = null;
  vi.useRealTimers();
  await router.replace("/terminals");
});

describe("useGridDeepLink", () => {
  it("goes to the cell, and replaces the URL with the rest of its query", async () => {
    await router.push("/terminals?host=wsl&session=wsl-1&cwd=%2Fp");
    const before = window.history.length;
    const jump = vi.fn();
    mountGrid(jump);
    await flushPromises();
    expect(jump).toHaveBeenCalledTimes(1);
    expect(jump).toHaveBeenCalledWith(2);
    expect(router.currentRoute.value.name).toBe("terminals");
    expect(router.currentRoute.value.query).toEqual({ cwd: "/p" });
    expect(window.history).toHaveLength(before);
    expect(gridDeepLinkMissed.value).toBe(false);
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

  it("opens nothing for a cell it does not hold, says so, and the note goes after a while", async () => {
    vi.useFakeTimers();
    await router.push("/terminals?host=lx&session=wsl-1");
    const jump = vi.fn();
    mountGrid(jump);
    await flushPromises();
    expect(jump).not.toHaveBeenCalled();
    expect(gridDeepLinkMissed.value).toBe(true);
    expect(router.currentRoute.value.query).toEqual({});
    vi.runAllTimers();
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
    await router.push("/files?host=wsl&session=wsl-1");
    const jump = vi.fn();
    mountGrid(jump);
    await flushPromises();
    expect(jump).not.toHaveBeenCalled();
    expect(router.currentRoute.value.query).toEqual({ host: "wsl", session: "wsl-1" });
  });
});
