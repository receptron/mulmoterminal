import { describe, it, expect } from "vitest";
import { mount } from "@vue/test-utils";
import { h } from "vue";
import PluginFrame from "../../../src/components/PluginFrame.vue";
import { getPlugin } from "../../../src/plugins-registry";

// A plugin authored for a light surface gets a white one under it in MulmoTerminal's dark panel.
// The chart plugin draws its own surface for `data-appearance`, and a forced white mount would
// frame its dark cards in white.
const mountSurface = (followsAppearance: boolean | undefined) => {
  const wrapper = mount(PluginFrame, { props: { followsAppearance }, slots: { default: () => h("span", "view") }, attachTo: document.body });
  const host = wrapper.element instanceof HTMLElement ? wrapper.element : null;
  const surface = host?.shadowRoot?.querySelector("div");
  const style = { background: surface?.style.background, color: surface?.style.color };
  wrapper.unmount();
  return style;
};

describe("PluginFrame surface", () => {
  it("puts a light surface under a plugin that does not follow the appearance", () => {
    expect(mountSurface(undefined).background).toMatch(/#ffffff|rgb\(255, 255, 255\)/);
    expect(mountSurface(false).color).not.toBe("");
  });

  // Its body text still inherits, and no host is guaranteed to set a colour above the frame.
  it("leaves the background to a plugin that follows the appearance, but gives its text the theme's colour", () => {
    expect(mountSurface(true)).toEqual({ background: "", color: "var(--text)" });
  });

  it.each([
    "presentChart",
    "presentSpreadsheet",
    "presentShapeScript",
    "presentBrep",
    "presentDocument",
    "presentHtml",
    "presentForm",
    "presentMulmoScript",
    "presentCollection",
  ])("%s follows the appearance", (tool) => {
    expect(getPlugin(tool)?.followsAppearance).toBe(true);
  });
});

describe("PluginFrame clipping", () => {
  // Rounded corners need the overflow clipped, but `hidden` would make the mount a scroll container, and a
  // `position: sticky` inside a card would then stick to the mount, which never scrolls, instead of the pane.
  it("clips the card without making its mount a scroll container, keeping it a formatting context", () => {
    const wrapper = mount(PluginFrame, { props: {}, slots: { default: () => h("span", "view") }, attachTo: document.body });
    const host = wrapper.element instanceof HTMLElement ? wrapper.element : null;
    const mounted = host?.shadowRoot?.querySelector("div");
    expect([mounted?.style.overflow, mounted?.style.display]).toEqual(["clip", "flow-root"]);
    wrapper.unmount();
  });
});

describe("PluginFrame stylesheet", () => {
  // A reinstalled plugin's View replaces the old one in a card already drawn; its CSS has to follow.
  it("puts a changed stylesheet in place of the old one, and clears it when there is none", async () => {
    const wrapper = mount(PluginFrame, { props: { css: ".old{color:red}" }, slots: { default: () => h("span", "view") }, attachTo: document.body });
    const host = wrapper.element instanceof HTMLElement ? wrapper.element : null;
    const styles = () => [...(host?.shadowRoot?.querySelectorAll("style") ?? [])].map((style) => style.textContent ?? "");
    expect(styles()).toContain(".old{color:red}");
    await wrapper.setProps({ css: ".new{color:blue}" });
    expect(styles()).toContain(".new{color:blue}");
    expect(styles().join("")).not.toContain(".old");
    await wrapper.setProps({ css: undefined });
    expect(styles().join("")).not.toContain(".new");
    wrapper.unmount();
  });
});
