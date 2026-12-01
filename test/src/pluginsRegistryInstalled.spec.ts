import { describe, it, expect } from "vitest";
import { computed, defineComponent } from "vue";
import { getPlugin, removeInstalledPlugin, replaceInstalledPlugin } from "../../src/plugins-registry";

const View = defineComponent({ name: "InstalledView", render: () => null });

describe("installed plugin Views", () => {
  it("registers a View for a tool no shipped plugin draws", () => {
    expect(getPlugin("installedOnly")).toBeUndefined();
    expect(replaceInstalledPlugin({ toolName: "installedOnly", viewComponent: View, css: ".x{}" })).toBe(true);
    expect(getPlugin("installedOnly")).toMatchObject({ toolName: "installedOnly", viewComponent: View, css: ".x{}" });
  });

  it("leaves a shipped tool's View in place", () => {
    const shipped = getPlugin("presentChart");
    expect(shipped).toBeDefined();
    expect(replaceInstalledPlugin({ toolName: "presentChart", viewComponent: View })).toBe(false);
    expect(getPlugin("presentChart")).toBe(shipped);
  });

  it("puts a reinstalled View in place of the one loaded before", () => {
    const Second = defineComponent({ name: "SecondInstalledView", render: () => null });
    replaceInstalledPlugin({ toolName: "reinstalled", viewComponent: View });
    expect(replaceInstalledPlugin({ toolName: "reinstalled", viewComponent: Second })).toBe(true);
    expect(getPlugin("reinstalled")?.viewComponent).toBe(Second);
  });

  it("drops a removed plugin's View, and a card that read it sees it go", () => {
    const card = computed(() => getPlugin("removedLater")?.viewComponent ?? null);
    replaceInstalledPlugin({ toolName: "removedLater", viewComponent: View });
    expect(card.value).toBe(View);
    removeInstalledPlugin("removedLater");
    expect(card.value).toBeNull();
  });

  it("never removes a View this app ships", () => {
    const shipped = getPlugin("presentChart");
    removeInstalledPlugin("presentChart");
    expect(getPlugin("presentChart")).toBe(shipped);
  });

  it("is seen by a computed that read it before the View arrived", () => {
    const card = computed(() => getPlugin("arrivesLater")?.viewComponent ?? null);
    expect(card.value).toBeNull();
    replaceInstalledPlugin({ toolName: "arrivesLater", viewComponent: View });
    expect(card.value).toBe(View);
  });

  it("answers nothing for names every object has", () => {
    for (const name of ["constructor", "__proto__", "toString", "hasOwnProperty"]) expect(getPlugin(name), name).toBeUndefined();
  });
});
