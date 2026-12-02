// The Canvas's Apps button (#3741): offered where an app can be called for this cell, and only there.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { mount, flushPromises } from "@vue/test-utils";
import GuiPanel from "../../../src/components/GuiPanel.vue";
import AppLauncher from "../../../src/components/AppLauncher.vue";
import { requestCanvasApps, takeCanvasAppsRequest } from "../../../src/composables/canvasAppsRequest";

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
    [{ unavailable: "no-session" }, "a cell with no terminal running"],
  ])("is not offered for %j (%s)", async (props: Record<string, unknown>, why: string) => {
    expect(why).not.toBe("");
    const w = mountPanel(props);
    await flushPromises();
    expect(w.find('[data-testid="canvas-apps-btn"]').exists()).toBe(false);
  });

  it("is offered where the agent was started without the drawing tools", async () => {
    const w = mountPanel({ unavailable: "no-canvas-mcp" });
    await flushPromises();
    expect(w.find('[data-testid="canvas-apps-btn"]').exists()).toBe(true);
  });

  it("closes the list when the cell it was for loses its session", async () => {
    const w = mountPanel();
    await w.get('[data-testid="canvas-apps-btn"]').trigger("click");
    await w.setProps({ sessionId: null });
    await w.setProps({ sessionId: SESSION });
    expect(w.findComponent(AppLauncher).exists()).toBe(false);
  });

  it("opens the list when a shortcut or the palette asked, on a Canvas already showing or mounted by it", async () => {
    while (takeCanvasAppsRequest());
    const showing = mountPanel();
    await flushPromises();
    requestCanvasApps();
    await flushPromises();
    expect(showing.findComponent(AppLauncher).exists()).toBe(true);
    showing.unmount();

    requestCanvasApps();
    const mounted = mountPanel();
    await flushPromises();
    expect(mounted.findComponent(AppLauncher).exists()).toBe(true);
  });

  it("takes a request it cannot open, so it does not open later on its own", async () => {
    while (takeCanvasAppsRequest());
    requestCanvasApps();
    mountPanel({ host: "studio.local" });
    await flushPromises();
    const later = mountPanel();
    await flushPromises();
    expect(later.findComponent(AppLauncher).exists()).toBe(false);
  });

  it("tells the grid a card was stored when an app opened, and closes the list", async () => {
    const w = mountPanel({ unavailable: "no-canvas-mcp" });
    await w.get('[data-testid="canvas-apps-btn"]').trigger("click");
    w.findComponent(AppLauncher).vm.$emit("opened");
    await flushPromises();
    expect(w.emitted("appOpened")).toHaveLength(1);
    expect(w.findComponent(AppLauncher).exists()).toBe(false);
  });
});
