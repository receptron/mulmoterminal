// The grid's page numbers: one button per page, the current one pressed, a click asking for its page.
import { describe, expect, it } from "vitest";
import { mount } from "@vue/test-utils";
import { i18n } from "../../../src/i18n";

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
});
