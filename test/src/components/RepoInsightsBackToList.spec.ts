import { describe, it, expect, vi, beforeEach } from "vitest";
import { mount, flushPromises } from "@vue/test-utils";
import RepoInsightsPicker from "../../../src/components/RepoInsightsPicker.vue";
import RepoInsights from "../../../src/components/RepoInsights.vue";

beforeEach(() => {
  globalThis.fetch = vi.fn(async () => ({ ok: false, status: 500, json: async () => ({}) })) as unknown as typeof fetch;
});

describe("insights: back to the PR/issue list", () => {
  it("the repo picker asks for the list", async () => {
    const wrapper = mount(RepoInsightsPicker);
    await flushPromises();
    await wrapper.get("[data-testid=insights-to-list]").trigger("click");
    expect(wrapper.emitted("list")).toHaveLength(1);
    expect(wrapper.emitted("close")).toBeUndefined();
  });

  it("a repository's dashboard asks for the list, not the repo picker", async () => {
    const wrapper = mount(RepoInsights, { props: { repo: "octo/hello" }, global: { stubs: { InsightsChart: true, InsightsTile: true } } });
    await flushPromises();
    await wrapper.get("[data-testid=insights-to-list]").trigger("click");
    expect(wrapper.emitted("list")).toHaveLength(1);
    expect(wrapper.emitted("back")).toBeUndefined();
  });
});
