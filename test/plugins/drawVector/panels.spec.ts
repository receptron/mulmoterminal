import { describe, it, expect } from "vitest";
import { mount } from "@vue/test-utils";
import { readDrawing } from "../../../plugins/drawVector/drawing";
import type { VectorObject } from "../../../plugins/drawVector/objects";
import { treeRows } from "../../../plugins/drawVector/tree";
import ObjectTree from "../../../plugins/drawVector/ObjectTree.vue";
import PaintControls from "../../../plugins/drawVector/PaintControls.vue";
import AlignBar from "../../../plugins/drawVector/AlignBar.vue";

const { objects } = readDrawing({
  objects: [
    { kind: "rect", name: "back" },
    { kind: "group", name: "badge", visible: false, children: [{ kind: "ellipse", name: "disc", locked: true }] },
  ],
}).drawing;

function only(raw: Record<string, unknown>): VectorObject {
  const [object] = readDrawing({ objects: [raw] }).drawing.objects;
  if (!object) throw new Error("dropped");
  return object;
}

describe("ObjectTree", () => {
  const tree = (selection: number[][] = []) => mount(ObjectTree, { props: { rows: treeRows(objects), selection } });

  it("lists the tree top first, indented, with each object's visibility and lock", () => {
    const wrapper = tree();
    expect(wrapper.findAll("li").map((row) => row.text())).toEqual([
      expect.stringContaining("badge"),
      expect.stringContaining("disc"),
      expect.stringContaining("back"),
    ]);
    expect(wrapper.get('[data-testid="draw-row-1-0"]').attributes("style")).toContain("padding-left: 1.25rem");
    expect(wrapper.get('[data-testid="draw-row-visible-1"]').attributes("aria-pressed")).toBe("false");
    expect(wrapper.get('[data-testid="draw-row-locked-1-0"]').attributes("aria-pressed")).toBe("true");
  });

  it("selects, adds with Shift, toggles, and moves the one selected object", async () => {
    const wrapper = tree([[1, 0]]);
    await wrapper.get('[data-testid="draw-row-select-0"]').trigger("click");
    await wrapper.get('[data-testid="draw-row-select-1"]').trigger("click", { shiftKey: true });
    await wrapper.get('[data-testid="draw-row-visible-0"]').trigger("click");
    expect(wrapper.emitted("select")).toEqual([
      [[0], false],
      [[1], true],
    ]);
    expect(wrapper.emitted("toggle")).toEqual([[[0], "visible"]]);
    expect(wrapper.get('[data-testid="draw-row-select-1-0"]').attributes("aria-pressed")).toBe("true");
    const bottom = tree([[0]]);
    await bottom.get('[data-testid="draw-move-up"]').trigger("click");
    expect(bottom.emitted("move")).toEqual([[[0], 1]]);
    expect(
      tree([[0], [1]])
        .find('[data-testid="draw-move-up"]')
        .exists(),
    ).toBe(false);
  });

  it("disables moving past either end of the object's own stack", () => {
    const disabled = (selection: number[][], which: "up" | "down") =>
      tree(selection).get(`[data-testid="draw-move-${which}"]`).attributes("disabled") !== undefined;
    expect([disabled([[1]], "up"), disabled([[1]], "down")]).toEqual([true, false]);
    expect([disabled([[0]], "up"), disabled([[0]], "down")]).toEqual([false, true]);
    // The only child of its group can go neither way.
    expect([disabled([[1, 0]], "up"), disabled([[1, 0]], "down")]).toEqual([true, true]);
  });
});

describe("PaintControls", () => {
  const controls = (raw: Record<string, unknown>) => mount(PaintControls, { props: { object: only(raw) } });

  it("renames when the field is left, and changes the opacity as it is typed", async () => {
    const wrapper = controls({ kind: "rect", name: "box" });
    await wrapper.get("#draw-name").setValue("card");
    expect(wrapper.emitted("change")?.at(-1)).toEqual([{ name: "card" }]);
    const opacity = wrapper.get("#draw-opacity");
    if (!(opacity.element instanceof HTMLInputElement)) throw new Error("no opacity field");
    opacity.element.value = "40";
    await opacity.trigger("input");
    expect(wrapper.emitted("change")?.at(-1)).toEqual([{ opacity: 40 }]);
  });

  it("turns the fill and the outline off and on, and edits the outline's width, dashes, caps and joins", async () => {
    const wrapper = controls({ kind: "rect", fill: "#ff0000" });
    await wrapper.get('[data-testid="draw-fill-none"]').setValue(true);
    expect(wrapper.emitted("change")?.at(-1)).toEqual([{ fill: null }]);
    await wrapper.get('[data-testid="draw-stroke-none"]').setValue(false);
    expect(wrapper.emitted("change")?.at(-1)).toEqual([{ stroke: { colour: "#000000", width: 2, cap: "butt", join: "miter" } }]);
    const stroked = controls({ kind: "rect", stroke: { colour: "#00f", width: 3 } });
    await stroked.get("#draw-dash").setValue("4, 2");
    expect(stroked.emitted("change")?.at(-1)).toEqual([{ stroke: { colour: "#0000ff", width: 3, cap: "butt", join: "miter", dash: [4, 2] } }]);
    await stroked.get("#draw-dash").setValue("4 nope");
    expect(stroked.emitted("change")?.at(-1)).toEqual([{ stroke: { colour: "#0000ff", width: 3, cap: "butt", join: "miter", dash: undefined } }]);
    await stroked.get("#draw-cap").setValue("round");
    expect(stroked.emitted("change")?.at(-1)).toMatchObject([{ stroke: { cap: "round" } }]);
    await stroked.get('[data-testid="draw-stroke-none"]').setValue(true);
    expect(stroked.emitted("change")?.at(-1)).toEqual([{ stroke: null }]);
  });

  it("offers no fill for a line or an open path, and only a name and opacity for a group", () => {
    expect(controls({ kind: "line" }).find('[data-testid="draw-fill-none"]').exists()).toBe(false);
    expect(controls({ kind: "path", points: [] }).find('[data-testid="draw-fill-none"]').exists()).toBe(false);
    expect(controls({ kind: "path", points: [], closed: true }).find('[data-testid="draw-fill-none"]').exists()).toBe(true);
    const group = controls({ kind: "group", children: [] });
    expect(group.find("#draw-opacity").exists()).toBe(true);
    expect(group.find('[data-testid="draw-stroke-none"]').exists()).toBe(false);
  });

  it("holds a locked object's fields still, and says why", () => {
    const wrapper = controls({ kind: "rect", name: "pinned", locked: true });
    expect(wrapper.find('[data-testid="draw-paint-locked"]').exists()).toBe(true);
    expect(wrapper.get("fieldset").attributes()).toHaveProperty("disabled");
  });
});

describe("AlignBar", () => {
  it("offers alignment for two objects and distribution for three", async () => {
    expect(
      mount(AlignBar, { props: { count: 1 } })
        .find('[data-testid="draw-align"]')
        .exists(),
    ).toBe(false);
    const two = mount(AlignBar, { props: { count: 2 } });
    await two.get('[data-testid="draw-align-left"]').trigger("click");
    expect(two.emitted("align")).toEqual([["left"]]);
    expect(two.get('[data-testid="draw-distribute-horizontal"]').attributes()).toHaveProperty("disabled");
    const three = mount(AlignBar, { props: { count: 3 } });
    await three.get('[data-testid="draw-distribute-vertical"]').trigger("click");
    expect(three.emitted("distribute")).toEqual([["vertical"]]);
  });
});

describe("the panels' words", () => {
  it("are words, not keys, in every panel", () => {
    const text = [
      mount(ObjectTree, { props: { rows: treeRows(objects), selection: [[0]] } }).text(),
      mount(PaintControls, { props: { object: only({ kind: "rect", stroke: "#000" }) } }).text(),
      mount(AlignBar, { props: { count: 3 } }).html(),
    ].join(" ");
    expect(text).not.toMatch(/drawVector\./);
    expect(text).toContain("Objects");
    expect(text).toContain("Fill and outline");
    expect(text).toContain("Align left edges");
  });
});
