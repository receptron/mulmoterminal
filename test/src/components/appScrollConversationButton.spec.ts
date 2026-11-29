import { describe, it, expect, vi, beforeAll } from "vitest";
import { mount, shallowMount } from "@vue/test-utils";
import { i18n } from "../../../src/i18n";

vi.mock("../../../src/composables/usePubSub", () => ({
  usePubSub: () => ({ subscribe: () => () => {}, onReconnect: () => () => {} }),
}));

// xterm cannot open() in jsdom, and none of it is the subject: whether the button is drawn is decided
// from the connection view and the host's say-so (#3650).
vi.mock("../../../src/composables/useTerminalConnections", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../src/composables/useTerminalConnections")>()),
  attach: () => {},
  detach: () => {},
}));

beforeAll(() => {
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});

const { connView } = await import("../../../src/composables/useTerminalConnections");
const { initialConnView } = await import("../../../src/composables/connViewFrames");
const Terminal = (await import("../../../src/components/Terminal.vue")).default;
const AppScrollConversationButton = (await import("../../../src/components/AppScrollConversationButton.vue")).default;

const SLOT = "app-scroll-conversation";
const terminalWith = (scrolledUpInApp: boolean, conversationOpenable: boolean | undefined) => {
  connView.set(SLOT, { ...initialConnView("/w"), status: "connected", scrolledUpInApp });
  return shallowMount(Terminal, {
    props: { sessionId: "s1", connectKey: 0, cwd: "/w", persistKey: SLOT, ...(conversationOpenable === undefined ? {} : { conversationOpenable }) },
    global: { stubs: { teleport: true } },
  });
};
const buttonsIn = (wrapper: ReturnType<typeof terminalWith>) => wrapper.findAllComponents(AppScrollConversationButton);

describe("the conversation button over a scrolled-up full-screen agent", () => {
  it("is drawn while scrolled up in a terminal whose host can open the conversation", () => {
    expect(buttonsIn(terminalWith(true, true))).toHaveLength(1);
  });

  it("is not drawn at the bottom", () => {
    expect(buttonsIn(terminalWith(false, true))).toHaveLength(0);
  });

  // Absent is the command / launcher / single-view case, and false is a cell the collection pane
  // holds — either way pressing it would open nothing the user can see.
  it("is not drawn where the host cannot open the conversation", () => {
    expect(buttonsIn(terminalWith(true, false))).toHaveLength(0);
    expect(buttonsIn(terminalWith(true, undefined))).toHaveLength(0);
  });

  it("asks the host for the conversation when pressed", async () => {
    const wrapper = terminalWith(true, true);
    buttonsIn(wrapper)[0]?.vm.$emit("open");
    expect(wrapper.emitted("open-conversation")).toHaveLength(1);
  });
});

describe("AppScrollConversationButton", () => {
  it("says where it goes, in words and as its accessible name", () => {
    const button = mount(AppScrollConversationButton).get('[data-testid="app-scroll-conversation"]');
    const label = i18n.global.t("terminal.appScroll.open");
    expect(button.text()).toContain(label);
    expect(button.attributes("aria-label")).toBe(label);
  });

  it("emits open on click", async () => {
    const wrapper = mount(AppScrollConversationButton);
    await wrapper.get("button").trigger("click");
    expect(wrapper.emitted("open")).toHaveLength(1);
  });
});
