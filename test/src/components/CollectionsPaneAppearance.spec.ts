import { describe, it, expect, vi } from "vitest";
import { mount, flushPromises } from "@vue/test-utils";

// The collection views draw with the host's theme variables, so the pane's frame must not paint a
// light surface under them, as the Collections overlay's frame does not either.
vi.mock("@mulmoclaude/collection-plugin/vue", () => ({
  CollectionsIndexView: { name: "CollectionsIndexView", template: "<div>index</div>" },
  CollectionView: { name: "CollectionView", template: "<div>collection</div>" },
  FeedsView: { name: "FeedsView", template: "<div>feeds</div>" },
  configureCollectionUi: () => {},
}));
vi.mock("../../../src/components/PluginFrame.vue", () => ({
  default: { name: "PluginFrame", props: { css: String, height: String, followsAppearance: Boolean }, template: "<div><slot /></div>" },
}));
vi.mock("../../../src/components/SharedAppPreview.vue", () => ({
  default: { name: "SharedAppPreview", props: ["cwd", "pickerTarget"], template: "<div>the preview</div>" },
}));
vi.mock("../../../src/composables/collectionProject", () => ({
  projectIdForCwd: async () => "p1",
}));

const CollectionsPane = (await import("../../../src/components/CollectionsPane.vue")).default;

describe("CollectionsPane's frame", () => {
  it("leaves the surface to the collection views, which follow the appearance", async () => {
    globalThis.fetch = vi.fn(async () => new Response(JSON.stringify({ declared: false }), { status: 200 }));
    const wrapper = mount(CollectionsPane, { props: { cwd: "/srv/plain" } });
    await flushPromises();
    expect(wrapper.findComponent({ name: "PluginFrame" }).props("followsAppearance")).toBe(true);
  });
});
