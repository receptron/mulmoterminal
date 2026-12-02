// The Canvas's Apps button (#3741): offered where an app can be called for this cell, and only there.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { mount, flushPromises } from "@vue/test-utils";
import GuiPanel from "../../../src/components/GuiPanel.vue";
import AppLauncher from "../../../src/components/AppLauncher.vue";

vi.mock("../../../src/composables/usePubSub", () => ({ usePubSub: () => ({ subscribe: () => () => {} }) }));

const SESSION = "0da31c26-6acd-4492-9e04-cb4ec4ea294a";
const mountPanel = (props: Record<string, unknown> = {}) =>
  mount(GuiPanel, { props: { sessionId: SESSION, sendTextMessage: () => true, ...props }, global: { stubs: { PluginFrame: true, AppLauncher: true } } });

beforeEach(() => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => ({ ok: true, json: async () => ({ toolResults: [], tools: [] }) })),
  );
});

describe("the Canvas's Apps button", () => {
  it("opens and closes the Apps list for this cell", async () => {
    const w = mountPanel();
    await flushPromises();
    const button = w.get('[data-testid="canvas-apps-btn"]');
    expect(button.attributes("aria-pressed")).toBe("false");
    await button.trigger("click");
    expect(w.findComponent(AppLauncher).props("sessionId")).toBe(SESSION);
    await button.trigger("click");
    expect(w.findComponent(AppLauncher).exists()).toBe(false);
  });

  it.each([
    [{ sessionId: null }, "no session"],
    [{ host: "studio.local" }, "a remote cell, whose server the route does not reach"],
    [{ unavailable: "no-canvas-mcp" }, "a Canvas that cannot show anything"],
  ])("is not offered for %j (%s)", async (props: Record<string, unknown>, why: string) => {
    expect(why).not.toBe("");
    const w = mountPanel(props);
    await flushPromises();
    expect(w.find('[data-testid="canvas-apps-btn"]').exists()).toBe(false);
  });

  it("closes the list when the cell it was for loses its session", async () => {
    const w = mountPanel();
    await w.get('[data-testid="canvas-apps-btn"]').trigger("click");
    await w.setProps({ sessionId: null });
    await w.setProps({ sessionId: SESSION });
    expect(w.findComponent(AppLauncher).exists()).toBe(false);
  });
});
