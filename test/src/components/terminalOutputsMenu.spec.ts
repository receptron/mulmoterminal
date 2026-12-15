// Where the Outputs menu is drawn: an agent cell and a shell cell on this machine, never a remote one.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { mount, flushPromises } from "@vue/test-utils";

// The menu is teleported to <body>; rendering it in place keeps it inside the wrapper these tests query.
const INLINE_TELEPORT = { stubs: { teleport: true } };

vi.mock("../../../src/composables/usePubSub", () => ({
  usePubSub: () => ({ subscribe: () => () => {}, onReconnect: () => () => {} }),
}));

vi.mock("../../../src/composables/useTerminalConnections", async () => {
  const { reactive } = await import("vue");
  return {
    connView: reactive(new Map()),
    attach: () => {},
    setFont: () => {},
    setTheme: () => {},
    detach: () => {},
    release: () => {},
    retarget: () => {},
    terminate: () => {},
    fit: () => {},
    focus: () => {},
    insertText: () => {},
    sendView: () => {},
    readBuffer: () => null,
    submitText: () => true,
    isClaudeTarget: () => false,
  };
});

// The hint's text is translated through a server round trip; the English is shown first and is
// what this spec is about.
vi.mock("../../../src/utils/translateUiSentence", () => ({ translateUiSentence: async (s: string) => s }));

class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}

// Module scope: a component's module load is not a test's work (see CLAUDE.md).
const Terminal = (await import("../../../src/components/Terminal.vue")).default;
const OutputsMenu = (await import("../../../src/components/OutputsMenu.vue")).default;
const RunMenu = (await import("../../../src/components/RunMenu.vue")).default;

const WS = "/work/ws";

beforeEach(() => {
  globalThis.ResizeObserver = ResizeObserverStub as unknown as typeof ResizeObserver;
  globalThis.fetch = vi.fn(async () => ({ ok: true, status: 200, json: async () => ({}) }) as unknown as Response) as unknown as typeof fetch;
});
afterEach(() => vi.restoreAllMocks());

const mountTerminal = async (props: Record<string, unknown>) => {
  const w = mount(Terminal, { props: { sessionId: "s-1", connectKey: 1, persistKey: "outputs-spec", cwd: WS, ...props }, global: INLINE_TELEPORT });
  await flushPromises();
  return w;
};

describe("the Outputs menu in a terminal's header (#4052)", () => {
  it("is in an agent cell's header, asked for its own directory", async () => {
    const w = await mountTerminal({ runMenu: true, attention: "idle" });
    const menu = w.findComponent(OutputsMenu);
    expect(menu.exists()).toBe(true);
    expect(menu.props("cwd")).toBe(WS);
    expect(menu.props("attention")).toBe("idle");
    expect(menu.props("session")).toBe("s-1");
  });

  it("is in a shell cell's header, which has no Run menu", async () => {
    const w = await mountTerminal({ outputsMenu: true });
    expect(w.findComponent(OutputsMenu).exists()).toBe(true);
    expect(w.findComponent(OutputsMenu).props("session")).toBe("s-1");
    expect(w.findComponent(RunMenu).exists()).toBe(false);
  });

  // Enlarging another cell hides this header, and the menu with it; what arrived meanwhile is new.
  it("keeps the seen mark while the header is hidden", async () => {
    const answer = { body: { declared: true, files: [{ path: `${WS}/out/a.mp4`, mtimeMs: 1 }] } };
    globalThis.fetch = vi.fn(async () => ({ ok: true, status: 200, json: async () => answer.body }) as unknown as Response) as unknown as typeof fetch;
    const w = await mountTerminal({ runMenu: true });
    await w.setProps({ hideHeader: true });
    answer.body = {
      declared: true,
      files: [
        { path: `${WS}/out/b.mp4`, mtimeMs: 5 },
        { path: `${WS}/out/a.mp4`, mtimeMs: 1 },
      ],
    };
    await w.setProps({ hideHeader: false });
    await flushPromises();
    expect(w.find('[data-testid="outputs-menu-unseen"]').exists()).toBe(true);
  });

  // A different directory while the header was hidden starts its own baseline, not the old one's.
  it("forgets the seen mark when the directory changes while the header is hidden", async () => {
    const answer = { body: { declared: true, files: [{ path: `${WS}/out/a.mp4`, mtimeMs: 9 }] } };
    globalThis.fetch = vi.fn(async () => ({ ok: true, status: 200, json: async () => answer.body }) as unknown as Response) as unknown as typeof fetch;
    const w = await mountTerminal({ runMenu: true });
    await w.setProps({ hideHeader: true, cwd: "/work/other" });
    // Newer than the old directory's mark, so only a fresh baseline keeps the dot off.
    answer.body = { declared: true, files: [{ path: "/work/other/out/b.mp4", mtimeMs: 10 }] };
    await w.setProps({ hideHeader: false });
    await flushPromises();
    expect(w.find('[data-testid="outputs-menu-btn"]').exists()).toBe(true);
    expect(w.find('[data-testid="outputs-menu-unseen"]').exists()).toBe(false);
  });

  it("is not in a header that asked for neither", async () => {
    const w = await mountTerminal({});
    expect(w.findComponent(OutputsMenu).exists()).toBe(false);
  });

  it("is not on a remote cell, whose folders this server cannot list", async () => {
    const w = await mountTerminal({ runMenu: true, outputsMenu: true, remoteHost: "box" });
    expect(w.findComponent(OutputsMenu).exists()).toBe(false);
  });
});
