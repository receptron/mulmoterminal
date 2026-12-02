// What a cell tells its terminal about the conversation button (#3650): only where the grid says the
// pane can be seen, and only for an agent whose log the pane can read.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { mount, flushPromises, type VueWrapper } from "@vue/test-utils";
import TerminalCell from "../../../src/components/TerminalCell.vue";
import { TERMINAL_AGENTS, type TerminalAgent } from "../../../common/sessionAgent";

vi.mock("../../../src/composables/usePubSub", () => ({
  usePubSub: () => ({ subscribe: () => () => {}, onReconnect: () => () => {} }),
}));

vi.mock("../../../src/components/Terminal.vue", () => ({
  default: {
    name: "TerminalView",
    props: ["sessionId", "connectKey", "cwd", "hideHeader", "conversationOpenable"],
    emits: ["open-conversation"],
    template: '<div class="stub-term"><slot name="header-actions" /></div>',
  },
}));

const SESSION = "66666666-6666-6666-6666-666666666666";

beforeEach(() => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => ({ ok: true, json: () => Promise.resolve({ working: false, waiting: false, lastPrompt: null, question: null }) })),
  );
});
afterEach(() => vi.unstubAllGlobals());

async function mountCell(props: { conversationOpenable?: boolean; initialAgent?: TerminalAgent }): Promise<VueWrapper> {
  const w = mount(TerminalCell, {
    props: {
      uid: 3,
      cellId: "3",
      expanded: false,
      zoomed: false,
      initialSessionId: SESSION,
      initialCwd: "/home/me/p",
      defaultCwd: "/home/me/p",
      presets: [],
      home: "/home/me",
      cancellable: false,
      openSessionIds: [],
      openCwds: [],
      ...props,
    },
  });
  await flushPromises();
  return w;
}
const offered = (w: VueWrapper): unknown => w.findComponent({ name: "TerminalView" }).props("conversationOpenable");

describe("TerminalCell and the conversation button", () => {
  it("offers it for a readable agent's session where the grid says the pane can be seen", async () => {
    expect(offered(await mountCell({ conversationOpenable: true }))).toBe(true);
    expect(offered(await mountCell({ conversationOpenable: true, initialAgent: "codex" }))).toBe(true);
  });

  it("does not offer it where the grid says the pane cannot be seen", async () => {
    expect(offered(await mountCell({ conversationOpenable: false }))).toBe(false);
    expect(offered(await mountCell({}))).toBe(false);
  });

  // Every hosted agent has a reader now — muse was the last (#3375) — so every one is offered. The
  // agents the pane cannot read are pinned against the server's wiring in transcript-view-read.spec.
  it.each(TERMINAL_AGENTS)("offers it for a %s session", async (agent) => {
    expect(offered(await mountCell({ conversationOpenable: true, initialAgent: agent }))).toBe(true);
  });

  it("forwards the press to the grid as open-transcript", async () => {
    const w = await mountCell({ conversationOpenable: true });
    w.findComponent({ name: "TerminalView" }).vm.$emit("open-conversation");
    expect(w.emitted("open-transcript")).toHaveLength(1);
  });
});
