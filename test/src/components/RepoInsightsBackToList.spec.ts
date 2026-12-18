import { describe, it, expect, vi, beforeEach } from "vitest";
import { mount, flushPromises } from "@vue/test-utils";
import RepoInsightsPicker from "../../../src/components/RepoInsightsPicker.vue";
import RepoInsights from "../../../src/components/RepoInsights.vue";
import RepoInsightsOverlay from "../../../src/components/RepoInsightsOverlay.vue";
import { router } from "../../../src/router/index";
import { repoInsightsGoto, repoInsightsGotoRepo } from "../../../src/composables/useRepoInsightsView";
import { githubClose } from "../../../src/composables/useGithubView";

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

describe("insights overlay: the list button goes to /github and keeps where GitHub was opened from", () => {
  const ORIGIN = "/terminals?review=4139";
  const entries = [
    { name: "the repo picker", enter: () => repoInsightsGoto() },
    { name: "a repository's dashboard", enter: () => repoInsightsGotoRepo("octo/hello") },
  ];

  entries.forEach(({ name, enter }) =>
    it(`from ${name}`, async () => {
      await router.push(ORIGIN);
      enter();
      await flushPromises();
      const wrapper = mount(RepoInsightsOverlay, { global: { plugins: [router], stubs: { InsightsChart: true, InsightsTile: true } } });
      await flushPromises();
      await wrapper.get("[data-testid=insights-to-list]").trigger("click");
      await flushPromises();
      expect(router.currentRoute.value.name).toBe("github");
      githubClose();
      await flushPromises();
      expect(router.currentRoute.value.fullPath).toBe(ORIGIN);
      wrapper.unmount();
    }),
  );
});
