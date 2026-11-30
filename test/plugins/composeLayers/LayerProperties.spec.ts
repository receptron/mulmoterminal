import { describe, it, expect } from "vitest";
import { mount } from "@vue/test-utils";
import { readComposition } from "../../../plugins/composeLayers/composition";
import type { Layer } from "../../../plugins/composeLayers/layers";
import LayerProperties from "../../../plugins/composeLayers/LayerProperties.vue";

function layer(raw: Record<string, unknown>): Layer {
  const [read] = readComposition({ layers: [raw] }).composition.layers;
  if (!read) throw new Error("unreadable layer");
  return read;
}

/** Types into a field without leaving it: an `input` event and no `change`. */
async function typeInto(field: { element: Element; trigger: (event: string) => Promise<void> }, value: string) {
  if (!(field.element instanceof HTMLInputElement)) throw new Error("not an input");
  field.element.value = value;
  await field.trigger("input");
}

const form = (raw: Record<string, unknown>) => mount(LayerProperties, { props: { layer: layer(raw) } });

describe("LayerProperties", () => {
  it("changes a number as it is typed, ignores an emptied field, and keeps it when it is set", async () => {
    const wrapper = form({ kind: "fill" });
    const x = wrapper.get("#compose-x");
    await typeInto(x, "12");
    await typeInto(x, "");
    await x.trigger("change");
    expect(wrapper.emitted("change")).toEqual([[{ x: 12 }]]);
    expect(wrapper.emitted("commit")).toHaveLength(1);
  });

  it("renames only when the field is left", async () => {
    const wrapper = form({ kind: "fill", name: "back" });
    const name = wrapper.get("#compose-name");
    await typeInto(name, "sky");
    expect(wrapper.emitted("change")).toBeUndefined();
    await name.trigger("change");
    expect(wrapper.emitted("change")).toEqual([[{ name: "sky" }]]);
  });

  it("offers a text layer's own fields", async () => {
    const wrapper = form({ kind: "text", text: "Hi" });
    await wrapper.get("#compose-text").setValue("Hello");
    await wrapper.get("#compose-font").setValue("serif");
    await wrapper.get("#compose-weight").setValue("700");
    expect(wrapper.emitted("change")).toEqual([[{ text: "Hello" }], [{ font: "serif" }], [{ weight: 700 }]]);
  });

  it("turns a shape's fill off and on, and has no fill for a line", async () => {
    const wrapper = form({ kind: "shape", fill: "#ff0000" });
    await wrapper.get('[data-testid="compose-fill-none"]').setValue(true);
    expect(wrapper.emitted("change")?.at(-1)).toEqual([{ fill: null }]);
    expect(form({ kind: "shape", shape: "line" }).find('[data-testid="compose-fill-none"]').exists()).toBe(false);
    expect(form({ kind: "shape", shape: "ellipse", fill: "#fff" }).find("#compose-corner-radius").exists()).toBe(false);
  });

  it("starts a gradient from the fill's colour, and edits its ends", async () => {
    const wrapper = form({ kind: "fill", colour: "#336699" });
    await wrapper.get('[data-testid="compose-gradient"]').setValue(true);
    expect(wrapper.emitted("change")?.at(-1)).toEqual([{ gradient: { kind: "linear", from: "#336699", to: "#ffffff", angle: 0 } }]);
    const gradient = form({ kind: "fill", gradient: { from: "#000", to: "#fff" } });
    await gradient.get("#compose-gradient-angle").setValue("45");
    expect(gradient.emitted("change")?.at(-1)).toEqual([{ gradient: { kind: "linear", from: "#000000", to: "#ffffff", angle: 45 } }]);
    await gradient.get('[data-testid="compose-gradient"]').setValue(false);
    expect(gradient.emitted("change")?.at(-1)).toEqual([{ gradient: undefined }]);
  });

  it("shows an image's path without letting it change", () => {
    const wrapper = form({ kind: "image", path: "/p/a.jpg" });
    expect(wrapper.text()).toContain("/p/a.jpg");
    expect(wrapper.find('input[value="/p/a.jpg"]').exists()).toBe(false);
  });

  it("holds a locked layer's fields still, and says why", () => {
    const wrapper = form({ kind: "fill", locked: true });
    expect(wrapper.find('[data-testid="compose-locked-note"]').exists()).toBe(true);
    expect(wrapper.get("fieldset").attributes()).toHaveProperty("disabled");
    // The blend menu and a photo's tone sliders sit inside the same fieldset, so they are held too.
    const photo = form({ kind: "image", path: "/p/a.jpg", locked: true });
    expect(photo.get("fieldset").element.contains(photo.get("#compose-blend").element)).toBe(true);
    expect(photo.get("fieldset").element.contains(photo.get("#compose-tone-exposure").element)).toBe(true);
  });

  it("offers a blend mode for every layer, normal by default", async () => {
    const wrapper = form({ kind: "text", text: "Hi" });
    expect(wrapper.get("#compose-blend").element).toHaveProperty("value", "normal");
    await wrapper.get("#compose-blend").setValue("screen");
    expect(wrapper.emitted("change")?.at(-1)).toEqual([{ blend: "screen" }]);
    expect(wrapper.emitted("commit")).toHaveLength(1);
  });

  it("gives a photo layer its own light and colour sliders, kept together, and a reset", async () => {
    const wrapper = form({ kind: "image", path: "/p/a.jpg", adjustments: { contrast: 10 } });
    expect(wrapper.find("#compose-tone-sharpness").exists()).toBe(false);
    // Labelled in retouchPhoto's own words, not by their keys.
    expect(wrapper.get('label[for="compose-tone-exposure"]').text()).toBe("Exposure");
    await wrapper.get("#compose-tone-exposure").setValue("1.5");
    expect(wrapper.emitted("change")?.at(-1)).toEqual([{ adjustments: { contrast: 10, exposure: 1.5 } }]);
    await wrapper.get('[data-testid="compose-tone-reset"]').trigger("click");
    expect(wrapper.emitted("change")?.at(-1)).toEqual([{ adjustments: undefined }]);
    expect(form({ kind: "image", path: "/p/a.jpg" }).get('[data-testid="compose-tone-reset"]').attributes()).toHaveProperty("disabled");
    expect(form({ kind: "fill" }).find('[data-testid="compose-tone"]').exists()).toBe(false);
  });
});
