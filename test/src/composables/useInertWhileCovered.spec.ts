// The grid cannot hold the keyboard while another screen is in front of it (#4240). jsdom does not act on `inert`, so
// these cover when it is set and where the keyboard goes back to; that it refuses focus is the browser's part.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent, h, nextTick, ref, vShow, withDirectives } from "vue";
import { flushPromises, mount } from "@vue/test-utils";
import { router } from "../../../src/router";
import { goToGrid } from "../../../src/composables/gridCover";
import { useInertWhileCovered } from "../../../src/composables/useInertWhileCovered";

const ENLARGED = 1;
const OTHER = 2;
const enlargedUid = ref<number | null>(null);
const tiles = ref([ENLARGED, OTHER]);
const inertAtPatch: boolean[] = [];

const Grid = defineComponent({
  setup() {
    const stage = ref<HTMLElement | null>(null);
    useInertWhileCovered(stage, { uid: () => enlargedUid.value, focus: (uid) => document.getElementById(`t${uid}`)?.focus() });
    return () => {
      inertAtPatch.push(stage.value?.hasAttribute("inert") ?? false);
      return h(
        "div",
        { ref: stage, "data-testid": "stage", "data-route": String(router.currentRoute.value.name) },
        tiles.value.map((uid) => h("textarea", { id: `t${uid}`, key: uid })),
      );
    };
  },
});

let wrapper: ReturnType<typeof mount> | null = null;
const mountGrid = () => (wrapper = mount(Grid, { attachTo: document.body }));
const isInert = (): boolean => document.querySelector("[data-testid=stage]")?.hasAttribute("inert") ?? false;
const terminal = (uid: number): HTMLElement | null => document.getElementById(`t${uid}`);
const visit = async (path: string): Promise<void> => {
  await router.push(path);
  await flushPromises();
};
const outside = (shown: boolean): HTMLElement => {
  const button = document.body.appendChild(document.createElement("button"));
  button.dataset.outside = "";
  vi.spyOn(button, "getClientRects").mockReturnValue(Object.assign([], { length: shown ? 1 : 0, item: () => null }));
  return button;
};

beforeEach(async () => {
  enlargedUid.value = null;
  tiles.value = [ENLARGED, OTHER];
  await visit("/terminals");
});
afterEach(() => {
  wrapper?.unmount();
  wrapper = null;
  document.querySelectorAll("[data-outside]").forEach((element) => element.remove());
});

describe("while a screen is in front", () => {
  it.each(["/github/board", "/overview", "/collections", "/files", "/library", "/office/documents"])("%s makes the grid inert", async (path) => {
    mountGrid();
    expect(isInert()).toBe(false);
    await visit(path);
    expect(isInert()).toBe(true);
    await visit("/github");
    expect(isInert()).toBe(true);
    await visit("/terminals");
    expect(isInert()).toBe(false);
  });

  it("the office's chat is the grid itself", async () => {
    mountGrid();
    await visit("/office");
    expect(isInert()).toBe(false);
  });

  it("takes the keyboard from the terminal that had it, at once", async () => {
    mountGrid();
    terminal(OTHER)?.focus();
    await router.push("/github/board");
    expect(document.activeElement).toBe(document.body);
  });

  it("is inert from the start when the page loads on such a screen", async () => {
    await visit("/github/board");
    mountGrid();
    expect(isInert()).toBe(true);
  });
});

describe("when the grid shows again", () => {
  it("gives the keyboard back to the terminal that had it", async () => {
    mountGrid();
    terminal(OTHER)?.focus();
    await visit("/github/board");
    outside(false).focus();
    await visit("/github");
    await visit("/terminals");
    expect(document.activeElement).toBe(terminal(OTHER));
  });

  it("gives it back from a screen that had it, hidden by the same patch", async () => {
    mountGrid();
    const Screen = defineComponent(
      () => () => withDirectives(h("section", h("input", { id: "search" })), [[vShow, router.currentRoute.value.name === "library"]]),
    );
    const screen = mount(Screen, { attachTo: document.body });
    const search = document.getElementById("search");
    if (!search) throw new Error("no search field");
    const rects = () => Object.assign([], { length: search.parentElement?.style.display === "none" ? 0 : 1, item: () => null });
    vi.spyOn(search, "getClientRects").mockImplementation(rects);
    terminal(OTHER)?.focus();
    await visit("/library");
    search.focus();
    await visit("/terminals");
    expect(document.activeElement).toBe(terminal(OTHER));
    screen.unmount();
  });

  it("gives it to nothing when nothing in the grid had it", async () => {
    mountGrid();
    await visit("/github/board");
    await visit("/terminals");
    expect(document.activeElement).toBe(document.body);
  });

  it("gives it to the terminal enlarged meanwhile, not to the one put out of sight", async () => {
    mountGrid();
    terminal(OTHER)?.focus();
    await visit("/office/documents");
    enlargedUid.value = ENLARGED;
    await visit("/office");
    expect(document.activeElement).toBe(terminal(ENLARGED));
  });

  it("gives it to the enlarged terminal when the page loaded under the screen", async () => {
    enlargedUid.value = ENLARGED;
    await visit("/github/board");
    mountGrid();
    await visit("/terminals");
    expect(document.activeElement).toBe(terminal(ENLARGED));
  });

  it("does nothing when the terminal that had it is gone", async () => {
    mountGrid();
    terminal(OTHER)?.focus();
    await visit("/github/board");
    tiles.value = [ENLARGED];
    await visit("/terminals");
    expect(document.activeElement).toBe(document.body);
  });

  it("leaves it with a control on screen that has it", async () => {
    mountGrid();
    terminal(OTHER)?.focus();
    await visit("/github/board");
    const toolbar = outside(true);
    toolbar.focus();
    await visit("/terminals");
    expect(document.activeElement).toBe(toolbar);
  });

  it("leaves it with a terminal that took it as the grid came back", async () => {
    mountGrid();
    terminal(OTHER)?.focus();
    await visit("/github/board");
    const back = goToGrid("/terminals");
    terminal(ENLARGED)?.focus();
    await back;
    await flushPromises();
    expect(document.activeElement).toBe(terminal(ENLARGED));
  });

  it("is open before anything in it is patched", async () => {
    mountGrid();
    await visit("/github/board");
    inertAtPatch.length = 0;
    await visit("/terminals");
    expect(inertAtPatch).toEqual([false]);
  });
});

describe("goToGrid", () => {
  it("opens the grid before the route has changed, and only for as long as it takes", async () => {
    mountGrid();
    await visit("/github/board");
    const back = goToGrid("/terminals");
    expect(router.currentRoute.value.name).toBe("githubBoard");
    expect(isInert()).toBe(false);
    await back;
    expect(isInert()).toBe(false);
    await visit("/github/board");
    expect(isInert()).toBe(true);
  });

  it("covers the grid again when the navigation is refused", async () => {
    mountGrid();
    await visit("/github/board");
    const allow = router.beforeEach(() => false);
    await goToGrid("/terminals");
    await nextTick();
    allow();
    expect(isInert()).toBe(true);
  });

  it("covers it again when the navigation fails", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    mountGrid();
    await visit("/github/board");
    const allow = router.beforeEach(() => {
      throw new Error("refused");
    });
    await goToGrid("/terminals");
    allow();
    expect(isInert()).toBe(true);
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });
});
