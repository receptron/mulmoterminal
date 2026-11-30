import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from "vitest";
import { nextTick } from "vue";
import { mount, shallowMount } from "@vue/test-utils";
import { i18n } from "../../../src/i18n";

vi.mock("../../../src/composables/usePubSub", () => ({
  usePubSub: () => ({ subscribe: () => () => {}, onReconnect: () => () => {} }),
}));

// xterm cannot open() in jsdom, and none of it is the subject: whether the button is drawn is decided
// from the connection view and the host's say-so (#3650).
const exitCopyMode = vi.hoisted(() => vi.fn());
vi.mock("../../../src/composables/useTerminalConnections", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../src/composables/useTerminalConnections")>()),
  attach: () => {},
  detach: () => {},
  exitCopyMode,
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
type Scroll = { scrolledUpInApp?: boolean; inCopyMode?: boolean; copyModeAtTop?: boolean };
// Longer than the hold Terminal.vue puts on the wheel's flag.
const PAST_HOLD_MS = 1000;
const terminalWith = async (scroll: boolean | Scroll, conversationOpenable: boolean | undefined) => {
  const state = typeof scroll === "boolean" ? { scrolledUpInApp: scroll } : scroll;
  connView.set(SLOT, { ...initialConnView("/w"), status: "connected", ...state });
  const wrapper = shallowMount(Terminal, {
    props: { sessionId: "s1", connectKey: 0, cwd: "/w", persistKey: SLOT, ...(conversationOpenable === undefined ? {} : { conversationOpenable }) },
    global: { stubs: { teleport: true } },
  });
  await vi.advanceTimersByTimeAsync(PAST_HOLD_MS);
  await nextTick();
  return wrapper;
};
const buttonsIn = (wrapper: Awaited<ReturnType<typeof terminalWith>>) => wrapper.findAllComponents(AppScrollConversationButton);

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("the conversation button over a scrolled-up full-screen agent", () => {
  it("is drawn while scrolled up in a terminal whose host can open the conversation", async () => {
    expect(buttonsIn(await terminalWith(true, true))).toHaveLength(1);
  });

  it("is not drawn at the bottom", async () => {
    expect(buttonsIn(await terminalWith(false, true))).toHaveLength(0);
  });

  // Absent is the command / launcher / single-view case, and false is a cell the collection pane
  // holds — either way pressing it would open nothing the user can see.
  it("is not drawn where the host cannot open the conversation", async () => {
    expect(buttonsIn(await terminalWith(true, false))).toHaveLength(0);
    expect(buttonsIn(await terminalWith(true, undefined))).toHaveLength(0);
  });

  it("asks the host for the conversation when pressed", async () => {
    exitCopyMode.mockClear();
    const wrapper = await terminalWith(true, true);
    buttonsIn(wrapper)[0]?.vm.$emit("open");
    expect(wrapper.emitted("open-conversation")).toHaveLength(1);
    expect(exitCopyMode).not.toHaveBeenCalled();
  });

  // The default TUI (#3649): tmux's copy-mode is what scrolls, and its top is where it stops.
  it("is drawn at the top of the pane's copy-mode history, and not below it", async () => {
    expect(buttonsIn(await terminalWith({ inCopyMode: true, copyModeAtTop: true }, true))).toHaveLength(1);
    expect(buttonsIn(await terminalWith({ inCopyMode: true, copyModeAtTop: false }, true))).toHaveLength(0);
    expect(buttonsIn(await terminalWith({ inCopyMode: true, copyModeAtTop: true }, false))).toHaveLength(0);
  });

  // The browser sees tmux as the program, so the wheel's flag is up for a copy-mode scroll too. Below
  // the top it must not offer anything: tmux still has history to show (found by driving it).
  it("is not drawn below the top of copy-mode, though the wheel's flag is up", async () => {
    expect(buttonsIn(await terminalWith({ inCopyMode: true, copyModeAtTop: false, scrolledUpInApp: true }, true))).toHaveLength(0);
  });

  // Before the server can say a scroll is copy-mode, the wheel's flag alone must not draw the button.
  it("waits before trusting the wheel's flag on its own", async () => {
    connView.set(SLOT, { ...initialConnView("/w"), status: "connected", scrolledUpInApp: true });
    const wrapper = shallowMount(Terminal, {
      props: { sessionId: "s1", connectKey: 0, cwd: "/w", persistKey: SLOT, conversationOpenable: true },
      global: { stubs: { teleport: true } },
    });
    await nextTick();
    expect(buttonsIn(wrapper)).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(PAST_HOLD_MS);
    await nextTick();
    expect(buttonsIn(wrapper)).toHaveLength(1);
  });

  // So closing the conversation comes back to a live terminal, not to a history view eating keys.
  it("leaves copy-mode before asking for the conversation", async () => {
    exitCopyMode.mockClear();
    const wrapper = await terminalWith({ inCopyMode: true, copyModeAtTop: true }, true);
    buttonsIn(wrapper)[0]?.vm.$emit("open");
    expect(exitCopyMode).toHaveBeenCalledWith(SLOT);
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
