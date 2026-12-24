import { shallowMount, flushPromises } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";
import App from "../../../src/App.vue";
import NoCellBar from "../../../src/components/NoCellBar.vue";
import ScreenTabs from "../../../src/components/ScreenTabs.vue";

describe("the bar of the sessions without a cell", () => {
  it("is in the app, after the screens it is to be over", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("{}")),
    );
    const app = shallowMount(App);
    await flushPromises();
    const bar = app.findComponent(NoCellBar);
    expect(bar.exists()).toBe(true);
    const order = app.findComponent(ScreenTabs).element.compareDocumentPosition(bar.element);
    expect(order & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    app.unmount();
    vi.unstubAllGlobals();
  });
});
