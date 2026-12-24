// What is half typed in Accounting or in a collection's form when the page is left (#4336).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import { h } from "vue";

vi.mock("@mulmoclaude/accounting-plugin/vue", () => ({
  configureAccountingUi: () => undefined,
  AccountingView: { name: "AccountingView", render: () => h("input", { type: "text", "data-field": "book" }) },
}));
vi.mock("@mulmoclaude/collection-plugin/vue", async () => {
  const { defineComponent, h: draw, ref } = await import("vue");
  const CollectionView = defineComponent({
    name: "CollectionView",
    setup() {
      const isEditing = ref(true);
      const hasRow = ref(true);
      const button = (id: string, onClick: () => void) => draw("button", { type: "button", "data-field": id, onClick });
      const text = (id: string) => draw("input", { type: "text", "data-field": id });
      const form = () =>
        draw("form", [
          text("title"),
          draw("input", { type: "date", "data-field": "day" }),
          hasRow.value ? text("row") : null,
          button("drop-row", () => (hasRow.value = false)),
          button("cancel", () => (isEditing.value = false)),
        ]);
      const agents = () => draw("select", { "data-field": "agent" }, [draw("option", "claude"), draw("option", "codex")]);
      const ask = () => draw("div", { role: "dialog" }, [draw("textarea", { "data-field": "chat" }), agents()]);
      return () => draw("div", [draw("input", { type: "text", "data-field": "search" }), isEditing.value ? form() : null, ask()]);
    },
  });
  return {
    configureCollectionUi: () => undefined,
    CollectionsIndexView: { name: "CollectionsIndexView", template: "<div />" },
    CollectionView,
    FeedsView: { name: "FeedsView", template: "<div />" },
  };
});

const { router } = await import("../../../src/router/index");
const { screenTabs, closeScreenTab } = await import("../../../src/composables/useScreenTabs");
const { lastPlaceIn } = await import("../../../src/composables/overlayLastPlace");
const { officeMode } = await import("../../../src/composables/officeMode");
const AccountingOverlay = (await import("../../../src/components/AccountingOverlay.vue")).default;
const CollectionsBrowseOverlay = (await import("../../../src/components/CollectionsBrowseOverlay.vue")).default;

const STUBS = { CollectionChatPane: true, LaunchAgentPicker: true, ChatModalAgentPicker: true, OfficeGuide: true };
const BOOKS = "/collections/books";
const SLOW = { timeout: 8000 };
let wrapper: VueWrapper;

const goTo = async (path: string): Promise<void> => {
  await router.push(path);
  await flushPromises();
};
/** The browser's button, until the page has changed or the refusal has been told of, and the address is back. */
const goInHistory = async (delta: number): Promise<void> => {
  const settled = new Promise<void>((resolve) => {
    const stop = router.afterEach(() => {
      stop();
      resolve();
    });
  });
  router.go(delta);
  await settled;
  await vi.waitFor(() => expect(location.pathname).toBe(router.currentRoute.value.path), SLOW);
  await flushPromises();
};
const open = async (screen: typeof AccountingOverlay | typeof CollectionsBrowseOverlay, path: string): Promise<void> => {
  wrapper = mount(screen, { attachTo: document.body, global: { stubs: STUBS } });
  document.querySelector("[data-v-app]")?.setAttribute("id", "app");
  await goTo(path);
};
const goBack = (): Promise<void> => goInHistory(-1);
const inPlugin = (name: string): Element | null => {
  const roots = [...document.querySelectorAll("*")].flatMap(({ shadowRoot }) => (shadowRoot ? [shadowRoot] : []));
  return roots.map((root) => root.querySelector(`[data-field="${name}"]`)).find((element) => element !== null) ?? null;
};
const press = async (name: string): Promise<void> => {
  inPlugin(name)?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  await flushPromises();
};
const field = (name: string): HTMLInputElement | HTMLTextAreaElement | null => {
  const found = inPlugin(name);
  return found instanceof HTMLInputElement || found instanceof HTMLTextAreaElement ? found : null;
};
const type = (name: string, text: string): void => {
  const target = field(name);
  if (target === null) throw new Error(`no field ${name}`);
  target.value = text;
  target.dispatchEvent(new InputEvent("input", { bubbles: true, composed: true }));
};
const place = () => router.currentRoute.value.fullPath;
const confirm = vi.fn<(message?: string) => boolean>();

beforeEach(async () => {
  confirm.mockReset().mockReturnValue(false);
  vi.stubGlobal("confirm", confirm);
  await goTo("/terminals");
});
afterEach(() => {
  wrapper.unmount();
  vi.unstubAllGlobals();
});

describe("Accounting", () => {
  it("still has what was typed when it is opened again, and is not shown meanwhile", async () => {
    await open(AccountingOverlay, "/accounting");
    type("book", "My book");
    await goTo("/terminals");
    expect(wrapper.get("[role=region]").attributes("style")).toContain("display: none");
    await goTo("/accounting");
    expect(field("book")?.value).toBe("My book");
    expect(wrapper.get("[role=region]").attributes("style") ?? "").not.toContain("none");
    await goTo("/terminals");
    await goTo("/accounting");
    expect(field("book")?.value).toBe("My book");
    expect(confirm).not.toHaveBeenCalled();
  });

  it("is made anew when nothing was typed", async () => {
    await open(AccountingOverlay, "/accounting");
    const before = field("book");
    await goTo("/terminals");
    expect(field("book")).toBeNull();
    await goTo("/accounting");
    expect(field("book")).not.toBe(before);
  });
});

describe("a collection's form", () => {
  beforeEach(async () => {
    await goTo("/collections");
    await open(CollectionsBrowseOverlay, BOOKS);
  });

  it("asks before the browser's back button, and stays with what was typed", async () => {
    type("title", "draft");
    await goBack();
    expect(confirm).toHaveBeenCalledOnce();
    expect(place()).toBe(BOOKS);
    expect(field("title")?.value).toBe("draft");
    await goBack();
    expect(confirm).toHaveBeenCalledTimes(2);
    expect(place()).toBe(BOOKS);
  });

  // jsdom drops a traversal asked for during another, as a second press is; so the address is moved the way it leaves it.
  it("is back at its own address when a second press moved that on", async () => {
    type("title", "draft");
    const { position } = history.state;
    await goBack();
    router.options.history.go(-1, false);
    await vi.waitFor(() => expect(location.pathname).toBe("/collections"), SLOW);
    await vi.waitFor(() => expect([location.pathname, history.state.position]).toEqual([BOOKS, position]), SLOW);
    await flushPromises();
    expect(confirm).toHaveBeenCalledOnce();
    expect(field("title")?.value).toBe("draft");
    await goBack();
    expect(confirm).toHaveBeenCalledTimes(2);
  });

  it("keeps its entry when another screen is opened while the address is being put right", async () => {
    type("title", "draft");
    await goBack();
    router.options.history.go(-1, false);
    await vi.waitFor(() => expect(location.pathname).toBe("/collections"), SLOW);
    await goTo("/wiki");
    expect(place()).toBe("/wiki");
    await goBack();
    expect(place()).toBe(BOOKS);
  });

  it("does not ask when only the address changes and the form stays", async () => {
    await goTo(`${BOOKS}#section`);
    type("title", "draft");
    await goBack();
    expect(confirm).not.toHaveBeenCalled();
    expect(field("title")?.value).toBe("draft");
  });

  it("asks when only the project changes", async () => {
    await goTo(`${BOOKS}?project=p1`);
    type("title", "draft");
    await goBack();
    expect(confirm).toHaveBeenCalledOnce();
  });

  it("asks before the forward button", async () => {
    await goTo("/wiki");
    await goBack();
    type("title", "draft");
    await goInHistory(1);
    expect(confirm).toHaveBeenCalledOnce();
    expect(place()).toBe(BOOKS);
  });

  it("goes when the answer is yes, and is not asked about again", async () => {
    type("title", "draft");
    confirm.mockReturnValue(true);
    await goBack();
    expect(place()).toBe("/collections");
    await goInHistory(1);
    await goBack();
    expect(confirm).toHaveBeenCalledOnce();
  });

  it("is not carried into the next collection", async () => {
    await goTo("/collections/films");
    type("title", "draft");
    confirm.mockReturnValue(true);
    await goBack();
    expect(place()).toBe(BOOKS);
    expect(field("title")?.value).toBe("");
  });

  it("is not carried into a feed of the same name, nor another project's collection", async () => {
    type("title", "draft");
    await goTo("/feeds/books");
    expect(field("title")?.value).toBe("");
    type("title", "draft");
    await goTo("/feeds/books?project=p1");
    expect(field("title")?.value).toBe("");
  });

  it.each([
    { what: "a question half written for a chat", act: () => type("chat", "why") },
    {
      what: "a form whose row was typed in and taken out",
      act: async () => {
        type("row", "draft");
        await press("drop-row");
      },
    },
    { what: "a date not whole yet", act: () => field("day")?.dispatchEvent(new KeyboardEvent("keydown", { key: "1", bubbles: true, composed: true })) },
  ])("asks about $what", async ({ act }) => {
    await act();
    await goBack();
    expect(confirm).toHaveBeenCalledOnce();
  });

  it.each([
    { what: "nothing was typed", act: () => undefined },
    {
      what: "a key a date does not take was pressed",
      act: () => field("day")?.dispatchEvent(new KeyboardEvent("keydown", { key: "x", bubbles: true, composed: true })),
    },
    { what: "only the search was used", act: () => type("search", "abc") },
    { what: "only the agent for a chat was picked", act: () => inPlugin("agent")?.dispatchEvent(new Event("input", { bubbles: true, composed: true })) },
    {
      what: "the question was erased",
      act: () => {
        type("chat", "why");
        type("chat", "");
      },
    },
    {
      what: "the form was closed",
      act: async () => {
        type("title", "draft");
        await press("cancel");
      },
    },
  ])("does not ask when $what", async ({ act }) => {
    await act();
    await goBack();
    expect(confirm).not.toHaveBeenCalled();
    expect(place()).toBe("/collections");
  });

  it("does not hold up what navigates in the app", async () => {
    type("title", "draft");
    await goTo("/terminals");
    expect(confirm).not.toHaveBeenCalled();
    expect(place()).toBe("/terminals");
  });
});

describe("a page that was not gone to", () => {
  it("is not recorded as the screen in front", async () => {
    await goTo("/skills");
    await open(CollectionsBrowseOverlay, BOOKS);
    const skills = screenTabs.value.find(({ path }) => path === "/skills");
    await closeScreenTab(skills?.key ?? "");
    const last = lastPlaceIn(new Set(["skills"]));
    const tabs = screenTabs.value;
    type("title", "draft");
    await goBack();
    expect(screenTabs.value).toEqual(tabs);
    expect(last()).toBeNull();
  });

  it("does not switch office mode", async () => {
    await open(CollectionsBrowseOverlay, BOOKS);
    type("title", "draft");
    officeMode.value = true;
    await goBack();
    expect(confirm).toHaveBeenCalledOnce();
    expect(officeMode.value).toBe(true);
    officeMode.value = false;
  });

  it("is not recorded when another took its place", async () => {
    await open(CollectionsBrowseOverlay, BOOKS);
    const last = lastPlaceIn(new Set(["skills"]));
    await Promise.all([router.push("/skills"), router.push("/wiki")]);
    expect(place()).toBe("/wiki");
    expect(last()).toBeNull();
  });
});
