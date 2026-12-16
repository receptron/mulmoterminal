import { describe, it, expect } from "vitest";
import { mount } from "@vue/test-utils";
import FilesConflictBanner from "../../../src/components/FilesConflictBanner.vue";

describe("FilesConflictBanner", () => {
  it("offers Overwrite only while no save is out", async () => {
    const banner = mount(FilesConflictBanner, { props: { saving: true } });
    const overwrite = banner.get("[data-testid=files-conflict-overwrite]");
    expect(overwrite.attributes("disabled")).toBeDefined();
    await overwrite.trigger("click");
    expect(banner.emitted("overwrite")).toBeUndefined();

    await banner.setProps({ saving: false });
    expect(overwrite.attributes("disabled")).toBeUndefined();
    await overwrite.trigger("click");
    expect(banner.emitted("overwrite")).toHaveLength(1);
  });
});
