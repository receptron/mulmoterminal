// Where the office starts: asked once from its chat, and answered for whoever is still there.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import { i18n } from "../../../src/i18n";
import { router } from "../../../src/router/index";
import { officeMode } from "../../../src/composables/officeMode";

let decided = false;
let choices = 0;
vi.mock("../../../src/composables/officeBarState", () => ({
  officeStartDecided: () => {
    const was = decided;
    decided = true;
    return was;
  },
  officeChoices: () => choices,
}));
const startNew = vi.fn();
const openChat = vi.fn();
let hasRoom = true;
const PAST = { id: "s1", title: "Sales report", mtime: 1, account: null, state: "free", uid: null };
vi.mock("../../../src/composables/officeChats", async () => {
  const { ref } = await import("vue");
  return {
    useOfficeChats: () => ({ chats: ref([PAST]), status: ref("ready"), hasRoom: ref(hasRoom), load: async () => undefined, startNew, open: openChat }),
  };
});
let collections: { slug: string; title: string; icon: string }[] | null = [];
vi.mock("../../../src/composables/officeCollections", () => ({ readOfficeCollections: async () => collections }));

const OfficeBar = (await import("../../../src/components/OfficeBar.vue")).default;

let documents: unknown[] = [];
const DOC = { id: "d1", title: "Plan", kind: "document", updatedAt: 1, versions: 1, note: null, notes: [], sessions: [] };
const CLIENTS = { slug: "clients", title: "Clients", icon: "people" };

const showAt = async (path: string) => {
  await router.push(path);
  const wrapper = mount(OfficeBar, { global: { plugins: [i18n, router] } });
  await flushPromises();
  return wrapper;
};

beforeEach(() => {
  startNew.mockReset();
  openChat.mockReset();
  hasRoom = true;
  decided = false;
  choices = 0;
  documents = [];
  collections = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(JSON.stringify({ documents }))),
  );
});
afterEach(async () => {
  vi.unstubAllGlobals();
  await router.push("/terminals");
  officeMode.value = false;
});

describe("where the office starts", () => {
  it("is the documents for someone who has some", async () => {
    documents = [DOC];
    collections = [CLIENTS];
    const wrapper = await showAt("/office");
    expect(router.currentRoute.value.name).toBe("officeDocuments");
    wrapper.unmount();
  });

  it("is the collections for someone who has those and no document, still in the office", async () => {
    collections = [CLIENTS];
    const wrapper = await showAt("/office");
    expect(router.currentRoute.value.name).toBe("collections");
    expect(officeMode.value).toBe(true);
    wrapper.unmount();
  });

  it("is the documents for someone with neither, and the chat when neither list could be read", async () => {
    const empty = await showAt("/office");
    expect(router.currentRoute.value.name).toBe("officeDocuments");
    empty.unmount();
    await router.push("/terminals");
    decided = false;
    collections = null;
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("{}", { status: 500 })),
    );
    const unread = await showAt("/office");
    expect(router.currentRoute.value.name).toBe("office");
    unread.unmount();
    // An answer that carries no list is not a list known to be empty.
    decided = false;
    collections = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("{}")),
    );
    const malformed = await showAt("/office");
    expect(router.currentRoute.value.name).toBe("office");
    malformed.unmount();
  });

  it("is decided once: coming back to the chat stays in the chat", async () => {
    documents = [DOC];
    const first = await showAt("/office");
    first.unmount();
    const again = await showAt("/office");
    expect(router.currentRoute.value.name).toBe("office");
    again.unmount();
  });

  it("moves nobody who left the chat before the answer came", async () => {
    documents = [DOC];
    await router.push("/office");
    const wrapper = mount(OfficeBar, { global: { plugins: [i18n, router] } });
    wrapper.unmount();
    await router.push("/terminals");
    await flushPromises();
    expect(router.currentRoute.value.name).toBe("terminals");
  });

  // A document tab chosen while the lists are still being read is a choice; the start must not override it.
  it.each([
    ["a key", () => new KeyboardEvent("keydown", { key: "a" })],
    ["a press", () => new Event("pointerdown")],
    ["IME composition", () => new CompositionEvent("compositionstart")],
    ["text put in a box (a paste from the menu)", () => new Event("input")],
  ])("moves nobody who did something (%s) before the answer came", async (_name, input) => {
    let answer: () => void = () => undefined;
    const held = new Promise<Response>((resolve) => {
      answer = () => resolve(new Response(JSON.stringify({ documents: [] })));
    });
    vi.stubGlobal(
      "fetch",
      vi.fn(() => held),
    );
    await router.push("/office");
    const wrapper = mount(OfficeBar, { global: { plugins: [i18n, router] } });
    document.body.dispatchEvent(input());
    answer();
    await flushPromises();
    expect(router.currentRoute.value.name).toBe("office");
    wrapper.unmount();
  });

  it("moves nobody who chose a conversation before the answer came", async () => {
    documents = [DOC];
    let answer: () => void = () => undefined;
    const held = new Promise<Response>((resolve) => {
      answer = () => resolve(new Response(JSON.stringify({ documents })));
    });
    vi.stubGlobal(
      "fetch",
      vi.fn(() => held),
    );
    await router.push("/office");
    const wrapper = mount(OfficeBar, { global: { plugins: [i18n, router] } });
    choices += 1;
    answer();
    await flushPromises();
    expect(router.currentRoute.value.name).toBe("office");
    wrapper.unmount();
  });

  // The route is the conversation's again when the answer comes, but the user chose it this time.
  it("moves nobody who went to another place and came back before the answer came", async () => {
    documents = [DOC];
    let answer: () => void = () => undefined;
    const held = new Promise<Response>((resolve) => {
      answer = () => resolve(new Response(JSON.stringify({ documents })));
    });
    vi.stubGlobal(
      "fetch",
      vi.fn(() => held),
    );
    await router.push("/office");
    const wrapper = mount(OfficeBar, { global: { plugins: [i18n, router] } });
    await router.push("/office/documents");
    await router.push("/office");
    await flushPromises();
    answer();
    await flushPromises();
    expect(router.currentRoute.value.name).toBe("office");
    wrapper.unmount();
  });

  it("is not asked from a place the user opened by its own address", async () => {
    documents = [DOC];
    const wrapper = await showAt("/office/documents");
    expect(decided).toBe(false);
    wrapper.unmount();
  });
});

describe("the office's conversations", () => {
  const menuAt = async (path: string) => {
    decided = true;
    const wrapper = await showAt(path);
    await wrapper.get('[data-testid="office-chats-btn"]').trigger("click");
    return wrapper;
  };

  it("is one menu: a new chat first, then the earlier ones, and no button of its own for either", async () => {
    decided = true;
    const wrapper = await showAt("/office");
    expect(wrapper.find('[data-testid="office-new-chat-btn"]').exists()).toBe(false);
    expect(wrapper.find('[data-testid="office-documents-btn"]').exists()).toBe(false);
    await wrapper.get('[data-testid="office-chats-btn"]').trigger("click");
    const items = wrapper.findAll('[data-testid="office-chats-menu"] [role="menuitem"]').map((item) => item.attributes("data-testid"));
    expect(items).toEqual(["office-new-chat-btn", "office-chat-row"]);
    wrapper.unmount();
  });

  it("starts a new chat from the documents, and goes to it", async () => {
    const wrapper = await menuAt("/office/documents");
    await wrapper.get('[data-testid="office-new-chat-btn"]').trigger("click");
    await flushPromises();
    expect(startNew).toHaveBeenCalledTimes(1);
    expect(router.currentRoute.value.name).toBe("office");
    expect(wrapper.find('[data-testid="office-chats-menu"]').exists()).toBe(false);
    wrapper.unmount();
  });

  it("goes back to an earlier chat from the collections, staying in the office", async () => {
    await router.push("/office");
    const wrapper = await menuAt("/collections");
    await wrapper.get('[data-testid="office-chat-row"]').trigger("click");
    await flushPromises();
    expect(openChat).toHaveBeenCalledWith(PAST);
    expect(router.currentRoute.value.name).toBe("office");
    expect(officeMode.value).toBe(true);
    wrapper.unmount();
  });

  it("starts nothing when there is no room for another conversation", async () => {
    hasRoom = false;
    const wrapper = await menuAt("/office/documents");
    const item = wrapper.get('[data-testid="office-new-chat-btn"]');
    expect(item.attributes("disabled")).toBeDefined();
    await item.trigger("click");
    expect(startNew).not.toHaveBeenCalled();
    expect(router.currentRoute.value.name).toBe("officeDocuments");
    wrapper.unmount();
  });

  it("is lit while a conversation is what is on screen, and not on a place", async () => {
    decided = true;
    const chat = await showAt("/office");
    expect(chat.get('[data-testid="office-chats-btn"]').attributes("aria-current")).toBe("page");
    chat.unmount();
    const docs = await showAt("/office/documents");
    expect(docs.get('[data-testid="office-chats-btn"]').attributes("aria-current")).toBeUndefined();
    docs.unmount();
  });
});
