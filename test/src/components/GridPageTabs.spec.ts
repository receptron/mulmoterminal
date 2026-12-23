// The grid's page numbers: one button per page, the current one pressed, a click asking for its page.
import { describe, expect, it } from "vitest";
import { mount } from "@vue/test-utils";
import { router } from "../../../src/router";
import { i18n } from "../../../src/i18n";
import { pressedControl } from "../../../src/composables/pressedControl";

const GridPageTabs = (await import("../../../src/components/GridPageTabs.vue")).default;

describe("GridPageTabs", () => {
  it("shows a numbered button per page with the current page pressed, and asks for the page clicked", async () => {
    const tabs = mount(GridPageTabs, { props: { pages: 3, page: 1 }, global: { plugins: [i18n] } });
    const buttons = tabs.findAll("button");
    expect(buttons.map((b) => b.text())).toEqual(["1", "2", "3"]);
    expect(buttons.map((b) => b.attributes("aria-pressed"))).toEqual(["false", "true", "false"]);
    await buttons[2]?.trigger("click");
    expect(tabs.emitted("switch")).toEqual([[2]]);
    expect(tabs.get("nav").attributes("aria-label")).toBe("Grid tabs");
  });
  it("asks as the button that was pressed", async () => {
    const asked: (EventTarget | null)[] = [];
    const tabs = mount(GridPageTabs, { props: { pages: 3, page: 0, onSwitch: () => asked.push(pressedControl()) }, global: { plugins: [i18n] } });
    const button = tabs.findAll("button")[1];
    await button?.trigger("click");
    expect(asked).toEqual([button?.element]);
  });
  it("cannot be reached while a full-screen view is in front", async () => {
    await router.push("/terminals");
    const tabs = mount(GridPageTabs, { props: { pages: 2, page: 0 }, global: { plugins: [i18n] } });
    expect(tabs.get("nav").attributes("inert")).toBeUndefined();
    await router.push("/github/board");
    expect(tabs.get("nav").attributes("inert")).toBeDefined();
    await router.push("/terminals");
    expect(tabs.get("nav").attributes("inert")).toBeUndefined();
  });
});
