// The grid cannot hold the keyboard while another screen is in front of it (#4240). jsdom does not act on `inert`, so
// these cover when it is set and where the keyboard goes back to; that it refuses focus is the browser's part.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent, h, nextTick, ref, vShow, watch, withDirectives } from "vue";
import { flushPromises, mount } from "@vue/test-utils";
import { router } from "../../../src/router";
import { goToGrid } from "../../../src/composables/gridCover";
import { enlargedMayTakeFocus } from "../../../src/composables/sortEntrantFocus";
import { useInertWhileCovered } from "../../../src/composables/useInertWhileCovered";

const ENLARGED = 1;
const OTHER = 2;
const enlargedUid = ref<number | null>(null);
const tiles = ref([ENLARGED, OTHER]);
const lentUid = ref<number | null>(null);
const awaited = ref(false);
const inertAtPatch: boolean[] = [];
const mayTakeAtPatch: number[][] = [];

const Grid = defineComponent({
  setup() {
    const stage = ref<HTMLElement | null>(null);
    useInertWhileCovered(stage, {
      enlargedUid: () => enlargedUid.value,
      lentUid: () => lentUid.value,
      allUids: () => tiles.value,
      awaited: () => awaited.value,
      focus: (uid) => document.getElementById(`t${uid}`)?.focus(),
    });
    return () => {
      inertAtPatch.push(stage.value?.hasAttribute("inert") ?? false);
      mayTakeAtPatch.push(tiles.value.filter(enlargedMayTakeFocus));
      return h(
        "div",
        { ref: stage, "data-testid": "stage", "data-route": String(router.currentRoute.value.name) },
        tiles.value.map((uid) => h("div", { "data-uid": uid, key: uid }, h("textarea", { id: `t${uid}` }))),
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
  lentUid.value = null;
  awaited.value = false;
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

  it("gives it back to the field inside a plugin's shadow root", async () => {
    mountGrid();
    const host = document.querySelector("[data-uid]")?.appendChild(document.createElement("div"));
    const field = host?.attachShadow({ mode: "open" }).appendChild(document.createElement("input"));
    field?.focus();
    expect(host?.shadowRoot?.activeElement).toBe(field);
    await visit("/library");
    expect(host?.shadowRoot?.activeElement).toBeNull();
    await visit("/terminals");
    expect(host?.shadowRoot?.activeElement).toBe(field);
  });

  const comeBackWithout = async (field: Partial<HTMLElement>, testid = ""): Promise<Element | null> => {
    const box = Object.assign(document.createElement("input"), field);
    box.dataset.testid = testid;
    terminal(OTHER)?.parentElement?.appendChild(box);
    box.focus();
    await visit("/collections");
    box.remove();
    await visit("/terminals");
    return document.activeElement;
  };

  it.each([
    ["message box", {}, "chat-input"],
    ["terminal", { className: "xterm-helper-textarea" }, ""],
  ])("gives it to the cell whose %s had it when that is a new one, unless it is out of sight", async (_what, field, testid) => {
    mountGrid();
    expect(await comeBackWithout(field, testid)).toBe(terminal(OTHER));
    terminal(OTHER)?.blur();
    enlargedUid.value = ENLARGED;
    await flushPromises();
    expect(await comeBackWithout(field, testid)).toBe(document.body);
  });

  it("does not give it to a session in place of a note that closed", async () => {
    mountGrid();
    expect(await comeBackWithout({}, "cell-memo-input")).toBe(document.body);
  });

  it("counts a cell added in the same patch", async () => {
    const added = 3;
    const Parent = defineComponent(() => {
      watch(router.currentRoute, ({ name }) => name === "office" && (tiles.value = [...tiles.value, added]));
      return () => h(Grid);
    });
    wrapper = mount(Parent, { attachTo: document.body });
    await visit("/office/documents");
    mayTakeAtPatch.length = 0;
    await visit("/office");
    expect(tiles.value).toContain(added);
    expect(mayTakeAtPatch).toEqual([[]]);
  });

  it("lets no terminal take it by itself in that patch", async () => {
    mountGrid();
    await visit("/collections");
    mayTakeAtPatch.length = 0;
    await visit("/terminals");
    expect(mayTakeAtPatch).toEqual([[]]);
    expect(tiles.value.filter(enlargedMayTakeFocus)).toEqual(tiles.value);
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

  it("lets only the cell coming back from a collection not take the keyboard", async () => {
    mountGrid();
    await visit("/collections");
    lentUid.value = OTHER;
    mayTakeAtPatch.length = 0;
    const back = goToGrid("/terminals");
    terminal(ENLARGED)?.focus();
    await back;
    await flushPromises();
    expect(mayTakeAtPatch.at(-1)).toEqual([ENLARGED]);
  });

  it("gives it to that cell only after the patch, and only when it is in sight", async () => {
    mountGrid();
    lentUid.value = OTHER;
    const goToLent = async (): Promise<Element | null> => {
      await visit("/collections");
      const back = goToGrid("/terminals");
      terminal(OTHER)?.focus();
      const stop = router.afterEach(() => terminal(OTHER)?.blur());
      await back;
      await flushPromises();
      stop();
      expect(mayTakeAtPatch.at(-1)).toEqual([ENLARGED]);
      return document.activeElement;
    };
    expect(await goToLent()).toBe(terminal(OTHER));
    enlargedUid.value = ENLARGED;
    terminal(OTHER)?.blur();
    await flushPromises();
    expect(await goToLent()).toBe(document.body);
  });

  it("gives the keyboard again to the cell gone to when the patch takes it away", async () => {
    mountGrid();
    enlargedUid.value = ENLARGED;
    await visit("/office/documents");
    const back = goToGrid("/terminals");
    const box = terminal(ENLARGED)?.parentElement?.appendChild(document.createElement("input"));
    box?.focus();
    const stop = router.afterEach(() => box?.remove());
    await back;
    await flushPromises();
    stop();
    expect(document.activeElement).toBe(terminal(ENLARGED));
  });

  it("leaves it free for the cell gone to while that has no terminal yet, and not when the screen was just closed", async () => {
    mountGrid();
    terminal(OTHER)?.focus();
    await visit("/github/board");
    awaited.value = true;
    await goToGrid("/terminals");
    await flushPromises();
    expect(document.activeElement).toBe(document.body);
    terminal(OTHER)?.focus();
    await visit("/github/board");
    await visit("/terminals");
    expect(document.activeElement).toBe(terminal(OTHER));
  });

  it("covers the grid again when the navigation is refused, and still knows what had the keyboard", async () => {
    mountGrid();
    terminal(OTHER)?.focus();
    await visit("/github/board");
    const allow = router.beforeEach(() => false);
    await goToGrid("/terminals");
    await nextTick();
    allow();
    expect(isInert()).toBe(true);
    outside(true).focus();
    outside(false).focus();
    await visit("/terminals");
    expect(document.activeElement).toBe(terminal(OTHER));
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
