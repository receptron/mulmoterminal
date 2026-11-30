import { describe, it, expect } from "vitest";
import { computed, defineComponent } from "vue";
import { getPlugin, registerInstalledPlugin } from "../../src/plugins-registry";

const View = defineComponent({ name: "InstalledView", render: () => null });

describe("installed plugin Views", () => {
  it("registers a View for a tool no shipped plugin draws", () => {
    expect(getPlugin("installedOnly")).toBeUndefined();
    expect(registerInstalledPlugin({ toolName: "installedOnly", viewComponent: View, css: ".x{}" })).toBe(true);
    expect(getPlugin("installedOnly")).toMatchObject({ toolName: "installedOnly", viewComponent: View, css: ".x{}" });
  });

  it("leaves a shipped tool's View in place", () => {
    const shipped = getPlugin("presentChart");
    expect(shipped).toBeDefined();
    expect(registerInstalledPlugin({ toolName: "presentChart", viewComponent: View })).toBe(false);
    expect(getPlugin("presentChart")).toBe(shipped);
  });

  it("keeps the first installed View for a name", () => {
    const Second = defineComponent({ name: "SecondInstalledView", render: () => null });
    registerInstalledPlugin({ toolName: "claimedTwice", viewComponent: View });
    expect(registerInstalledPlugin({ toolName: "claimedTwice", viewComponent: Second })).toBe(false);
    expect(getPlugin("claimedTwice")?.viewComponent).toBe(View);
  });

  it("is seen by a computed that read it before the View arrived", () => {
    const card = computed(() => getPlugin("arrivesLater")?.viewComponent ?? null);
    expect(card.value).toBeNull();
    registerInstalledPlugin({ toolName: "arrivesLater", viewComponent: View });
    expect(card.value).toBe(View);
  });

  it("answers nothing for names every object has", () => {
    for (const name of ["constructor", "__proto__", "toString", "hasOwnProperty"]) expect(getPlugin(name), name).toBeUndefined();
  });
});
