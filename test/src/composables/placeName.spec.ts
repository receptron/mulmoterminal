import { afterEach, describe, expect, it } from "vitest";
import { effectScope, nextTick } from "vue";
import { officeMode } from "../../../src/composables/officeMode";
import { placeName, usePlaceTitle } from "../../../src/composables/placeName";

afterEach(() => (officeMode.value = false));

describe("the name of the place on screen", () => {
  it("is MulmoTerminal in the grid and MulmoOffice in the office", () => {
    expect(placeName.value).toBe("MulmoTerminal");
    officeMode.value = true;
    expect(placeName.value).toBe("MulmoOffice");
  });

  // officeMode stays as it was under a full-screen view, so the name does too (officeMode.spec.ts).
  it("names the browser tab, and gives the grid back the title the page came with", async () => {
    document.title = "mulmoterminal";
    const scope = effectScope();
    scope.run(usePlaceTitle);
    expect(document.title).toBe("mulmoterminal");
    officeMode.value = true;
    await nextTick();
    expect(document.title).toBe("MulmoOffice");
    officeMode.value = false;
    await nextTick();
    expect(document.title).toBe("mulmoterminal");
    scope.stop();
  });
});
