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
      const close = (): void => void (isEditing.value = false);
      const form = () => draw("form", [draw("input", { type: "text", "data-field": "title" }), draw("button", { type: "button", onClick: close })]);
      const ask = () => draw("div", { role: "dialog" }, [draw("textarea", { "data-field": "chat" })]);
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
const { goToGrid } = await import("../../../src/composables/gridCover");
const { screenTabs } = await import("../../../src/composables/useScreenTabs");
const { browseNavigateToRecord, browseRouteSelectedId } = await import("../../../src/composables/useCollectionBrowse");
const { officeMode } = await import("../../../src/composables/officeMode");
const AccountingOverlay = (await import("../../../src/components/AccountingOverlay.vue")).default;
const CollectionsBrowseOverlay = (await import("../../../src/components/CollectionsBrowseOverlay.vue")).default;

const STUBS = { CollectionChatPane: true, LaunchAgentPicker: true, ChatModalAgentPicker: true, OfficeGuide: true };
const BOOKS = "/collections/books";
let wrapper: VueWrapper;

const goTo = async (path: string): Promise<void> => {
  await router.push(path);
  await flushPromises();
};
const goBack = async (): Promise<void> => {
  const settled = new Promise<void>((resolve) => {
    const stop = router.afterEach(() => {
      stop();
      resolve();
    });
  });
  router.back();
  await settled;
  await flushPromises();
};
const open = async (screen: typeof AccountingOverlay | typeof CollectionsBrowseOverlay, path: string): Promise<void> => {
  wrapper = mount(screen, { attachTo: document.body, global: { stubs: STUBS } });
  document.querySelector("[data-v-app]")?.setAttribute("id", "app");
  await goTo(path);
};
const field = (name: string): HTMLInputElement | HTMLTextAreaElement | null => {
  const roots = [...document.querySelectorAll("*")].flatMap(({ shadowRoot }) => (shadowRoot ? [shadowRoot] : []));
  const found = roots.map((root) => root.querySelector(`[data-field="${name}"]`)).find((element) => element !== null);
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
  it.each([
    { how: "the browser's back button", leave: goBack },
    { how: "another screen", leave: () => goTo("/wiki") },
  ])("asks before $how, and stays with what was typed", async ({ leave }) => {
    await goTo("/collections");
    await open(CollectionsBrowseOverlay, BOOKS);
    type("title", "draft");
    await leave();
    expect(confirm).toHaveBeenCalledOnce();
    expect(place()).toBe(BOOKS);
    expect(field("title")?.value).toBe("draft");
  });

  it("goes when the answer is yes, and is not asked about again", async () => {
    await goTo("/collections");
    await open(CollectionsBrowseOverlay, BOOKS);
    type("title", "draft");
    confirm.mockReturnValue(true);
    await goBack();
    expect(place()).toBe("/collections");
    await goTo(BOOKS);
    await goTo("/terminals");
    expect(confirm).toHaveBeenCalledOnce();
  });

  it("asks about a question half written for a chat", async () => {
    await open(CollectionsBrowseOverlay, BOOKS);
    type("chat", "why");
    await goTo("/terminals");
    expect(confirm).toHaveBeenCalledOnce();
  });

  it.each([
    { what: "nothing was typed", act: () => undefined },
    { what: "only the search was used", act: () => type("search", "abc") },
    {
      what: "the form was closed",
      act: async () => {
        type("title", "draft");
        field("title")?.closest("form")?.querySelector("button")?.click();
        await flushPromises();
      },
    },
  ])("does not ask when $what", async ({ act }) => {
    await open(CollectionsBrowseOverlay, BOOKS);
    await act();
    await goTo("/terminals");
    expect(confirm).not.toHaveBeenCalled();
    expect(place()).toBe("/terminals");
  });

  it("does not ask for a terminal picked in the grid", async () => {
    await open(CollectionsBrowseOverlay, BOOKS);
    type("title", "draft");
    await goToGrid("/terminals");
    expect(confirm).not.toHaveBeenCalled();
    expect(place()).toBe("/terminals");
  });

  it("leaves no trace of a page that was not gone to", async () => {
    await open(CollectionsBrowseOverlay, BOOKS);
    type("title", "draft");
    const tabs = screenTabs.value;
    const office = officeMode.value;
    await goTo("/skills");
    await goTo("/office");
    browseNavigateToRecord("other", "record-1");
    await flushPromises();
    expect(confirm).toHaveBeenCalledTimes(3);
    expect(screenTabs.value).toEqual(tabs);
    expect(officeMode.value).toBe(office);
    expect(browseRouteSelectedId()).toBeUndefined();
  });
});
