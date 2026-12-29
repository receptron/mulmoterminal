// The gone-quiet mark in a session cell's header and its thumbnail (#4387).
import { describe, it, expect, vi, afterEach } from "vitest";
import { mount, flushPromises } from "@vue/test-utils";
import TerminalCell from "../../../src/components/TerminalCell.vue";
import { connView } from "../../../src/composables/useTerminalConnections";
import { initialConnView } from "../../../src/composables/connViewFrames";

vi.mock("../../../src/composables/usePubSub", () => ({
  usePubSub: () => ({ subscribe: () => () => {}, onReconnect: () => () => {} }),
}));
vi.mock("../../../src/components/Terminal.vue", () => ({
  default: { name: "TerminalView", props: ["sessionId", "connectKey", "cwd", "hideHeader"], template: '<div class="stub-term" />' },
}));

const SESSION = "55555555-5555-5555-5555-555555555555";

async function mountCell(working: boolean, zoomed: boolean, expanded = false) {
  globalThis.fetch = vi.fn(async () => ({ ok: true, json: async () => ({ working, waiting: false, lastPrompt: null }) })) as unknown as typeof fetch;
  const w = mount(TerminalCell, {
    props: {
      uid: 1,
      cellId: "1",
      expanded,
      zoomed,
      initialSessionId: SESSION,
      initialCwd: null,
      defaultCwd: "/home/me/my-project",
      presets: [],
      home: "/home/me",
      cancellable: false,
      openSessionIds: [],
      openCwds: [],
    },
  });
  await flushPromises();
  return w;
}

afterEach(() => connView.clear());

describe("TerminalCell gone quiet", () => {
  it.each([
    ["header", false, false],
    ["header while enlarged", true, true],
    ["thumbnail", true, false],
  ])("marks a silent running session in its %s, and follows the server", async (_name, zoomed, expanded) => {
    connView.set("cell-1", { ...initialConnView(null), status: "connected", isSilent: true });
    const w = await mountCell(true, zoomed, expanded);
    expect(w.findAll('[data-testid="quiet-mark"]')).toHaveLength(1);
    const view = connView.get("cell-1");
    if (view) view.isSilent = false;
    await flushPromises();
    expect(w.find('[data-testid="quiet-mark"]').exists()).toBe(false);
  });

  it("leaves a silent session that is not running unmarked", async () => {
    connView.set("cell-1", { ...initialConnView(null), status: "connected", isSilent: true });
    const w = await mountCell(false, false);
    expect(w.find('[data-testid="quiet-mark"]').exists()).toBe(false);
  });
});
