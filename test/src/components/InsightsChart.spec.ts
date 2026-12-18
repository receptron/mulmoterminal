// The chart's table view: the canvas alone is unreadable to a keyboard or a screen reader, so the
// same numbers have to be reachable as a real table behind a real button.
import { describe, it, expect, vi, beforeAll } from "vitest";
import { mount } from "@vue/test-utils";
import { i18n } from "../../../src/i18n";

vi.mock("echarts/core", () => ({
  use: () => undefined,
  init: () => ({ setOption: () => undefined, resize: () => undefined, dispose: () => undefined }),
}));

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe(): void {}
    disconnect(): void {}
    unobserve(): void {}
  };
});

const InsightsChart = (await import("../../../src/components/InsightsChart.vue")).default;

const props = {
  title: "Issues",
  option: {},
  table: { categories: ["2026-01", "2026-02"], series: [{ name: "Opened", values: [3, null] }] },
};

describe("InsightsChart", () => {
  it("shows the numbers as a captioned table, in a focusable region, behind its button", async () => {
    const wrapper = mount(InsightsChart, { props, global: { plugins: [i18n] } });
    expect(wrapper.find("[data-testid=insights-chart-table]").exists()).toBe(false);
    await wrapper.get("[data-testid=insights-chart-table-toggle]").trigger("click");
    const region = wrapper.get("[data-testid=insights-chart-table-region]");
    expect(region.attributes("tabindex")).toBe("0");
    expect(region.attributes("aria-label")).toBe("Issues");
    const table = wrapper.get("[data-testid=insights-chart-table]");
    expect(table.get("caption").text()).toBe("Issues");
    expect(table.findAll("thead th").map((th) => th.text())).toHaveLength(2);
    expect(table.findAll("tbody tr").map((row) => row.get("th").text())).toEqual(["2026-01", "2026-02"]);
    expect(table.findAll("tbody td").map((td) => td.text())[0]).toBe("3");
    await wrapper.get("[data-testid=insights-chart-table-toggle]").trigger("click");
    expect(wrapper.find("[data-testid=insights-chart-table]").exists()).toBe(false);
  });

  it("heads the first column with the table's own category heading when it has one", async () => {
    const wrapper = mount(InsightsChart, { props: { ...props, table: { ...props.table, categoryHeading: "Severity" } }, global: { plugins: [i18n] } });
    await wrapper.get("[data-testid=insights-chart-table-toggle]").trigger("click");
    expect(wrapper.get("[data-testid=insights-chart-table] thead th").text()).toBe("Severity");
  });
});
