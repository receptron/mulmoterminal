import { describe, it, expect, vi, beforeEach } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import type { ToolResultComplete } from "gui-chat-protocol";
import { buildDrawResult } from "../../../plugins/drawVector/execute";
import { toSvg } from "../../../plugins/drawVector/svg";
import { agentDrawing } from "../../../plugins/drawVector/drawingData";
import { svgDataUrl } from "../../../plugins/drawVector/vectorExport";

vi.mock("../../../plugins/drawVector/vectorExport", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../../plugins/drawVector/vectorExport")>();
  return { ...actual, saveSvg: vi.fn(), savePng: vi.fn() };
});
const { saveSvg, savePng } = await import("../../../plugins/drawVector/vectorExport");
const View = (await import("../../../plugins/drawVector/View.vue")).default;

const logo = { title: "Logo", note: "for the site", width: 200, height: 100, objects: [{ kind: "rect", name: "box", width: 20, height: 20, x: 50, y: 50 }] };

function resultFor(args: Record<string, unknown>, viewState?: Record<string, unknown>): ToolResultComplete {
  const { data, message } = buildDrawResult(args);
  return { toolName: "drawVector", uuid: "u1", message, data, ...(viewState ? { viewState } : {}) };
}

const mountCard = (viewState?: Record<string, unknown>, sendTextMessage = vi.fn(() => true)) =>
  mount(View, { props: { selectedResult: resultFor(logo, viewState), sendTextMessage } });

const keptDrawing = (wrapper: ReturnType<typeof mountCard>) => {
  const update = wrapper.emitted("updateResult")?.at(-1)?.[0];
  const viewState = update && typeof update === "object" && "viewState" in update ? update.viewState : undefined;
  return viewState && typeof viewState === "object" && "drawing" in viewState ? viewState.drawing : undefined;
};

describe("drawVector card", () => {
  beforeEach(() => {
    vi.mocked(saveSvg).mockReset();
    vi.mocked(savePng).mockReset().mockResolvedValue(undefined);
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue(DOMRect.fromRect({ width: 200, height: 100 }));
    Object.defineProperty(Element.prototype, "setPointerCapture", { value: vi.fn(), configurable: true });
  });

  it("shows the title, the note, and the drawing as the very SVG the export saves", () => {
    const wrapper = mountCard();
    expect(wrapper.text()).toContain("Logo");
    expect(wrapper.text()).toContain("for the site");
    const agent = buildDrawResult(logo).data;
    if (!agent) throw new Error("no data");
    expect(wrapper.get('[data-testid="draw-preview"]').attributes("src")).toBe(svgDataUrl(toSvg(agentDrawing(agent))));
  });

  // The title area stays (it lays out the toolbar) but holds nothing for an untitled drawing.
  it("shows no title for an untitled drawing", () => {
    const untitled = { ...logo, title: undefined };
    const wrapper = mount(View, { props: { selectedResult: resultFor(untitled), sendTextMessage: vi.fn(() => true) } });
    expect(wrapper.get('[data-testid="draw-title"]').text()).toBe("");
    expect(wrapper.get('[data-testid="draw-title"]').attributes("title")).toBeUndefined();
    expect(mountCard().get('[data-testid="draw-title"]').text()).toContain("Logo");
  });

  it("redraws while an object is dragged, keeps it on release, and names the selection", async () => {
    const wrapper = mountCard();
    const surface = wrapper.get('[data-testid="draw-handles"]');
    const before = wrapper.get('[data-testid="draw-preview"]').attributes("src");
    await surface.trigger("pointerdown", { clientX: 50, clientY: 50, pointerId: 1 });
    await surface.trigger("pointermove", { clientX: 60, clientY: 55, pointerId: 1 });
    expect(wrapper.get('[data-testid="draw-preview"]').attributes("src")).not.toBe(before);
    expect(wrapper.emitted("updateResult")).toBeUndefined();
    await surface.trigger("pointerup", { pointerId: 1 });
    expect(keptDrawing(wrapper)).toMatchObject({ objects: [{ name: "box", x: 60, y: 55 }] });
    expect(wrapper.get('[data-testid="draw-hint"]').text()).toBe("box");
  });

  it("shows the user's drawing from viewState, sends it back, and goes back to the agent's", async () => {
    const agent = buildDrawResult(logo).data;
    const edited = { title: "Logo", width: 200, height: 100, background: null, objects: [{ ...agent?.objects[0], x: 10 }] };
    const sendTextMessage = vi.fn(() => true);
    const wrapper = mountCard({ drawing: edited }, sendTextMessage);
    await wrapper.get('[data-testid="draw-send"]').trigger("click");
    expect(sendTextMessage).toHaveBeenCalledWith(expect.stringContaining('"x":10'));
    expect(wrapper.get('[data-testid="draw-send"]').text()).toContain("Sent");
    await wrapper.get('[data-testid="draw-reset"]').trigger("click");
    expect(keptDrawing(wrapper)).toMatchObject({ objects: [{ x: 50 }] });
  });

  it("saves the SVG, and a PNG at the width asked for", async () => {
    const wrapper = mountCard();
    await wrapper.get('[data-testid="draw-save-svg"]').trigger("click");
    await wrapper.get("#draw-png-width").setValue("800");
    await wrapper.get('[data-testid="draw-save-png"]').trigger("click");
    await flushPromises();
    expect(vi.mocked(saveSvg)).toHaveBeenCalledTimes(1);
    expect(vi.mocked(savePng).mock.calls.map(([, width]) => width)).toEqual([800]);
    expect(wrapper.get('[data-testid="draw-save-png"]').attributes("title")).toBe("800 x 400");
  });

  it("draws nothing for data that is not a drawing", () => {
    const wrapper = mount(View, {
      props: { selectedResult: { toolName: "drawVector", uuid: "u1", message: "", data: { width: "x" } }, sendTextMessage: vi.fn(() => true) },
    });
    expect(wrapper.html()).toBe("<!--v-if-->");
  });

  describe("points and the pen", () => {
    const pathCard = () =>
      mount(View, {
        props: {
          selectedResult: resultFor({
            width: 200,
            height: 100,
            objects: [
              {
                kind: "path",
                name: "line",
                points: [
                  { x: 20, y: 20 },
                  { x: 80, y: 20 },
                  { x: 50, y: 60 },
                ],
              },
            ],
          }),
          sendTextMessage: vi.fn(() => true),
        },
      });

    it("offers point editing only for a selected path, then deletes a point and closes the path, keeping each", async () => {
      const wrapper = pathCard();
      expect(wrapper.get('[data-testid="draw-mode-points"]').attributes()).toHaveProperty("disabled");
      await wrapper.get('[data-testid="draw-handles"]').trigger("pointerdown", { clientX: 50, clientY: 30, pointerId: 1 });
      await wrapper.get('[data-testid="draw-handles"]').trigger("pointerup", { pointerId: 1 });
      await wrapper.get('[data-testid="draw-mode-points"]').trigger("click");
      expect(wrapper.find('[data-testid="draw-point-editor"]').exists()).toBe(true);
      await wrapper.get('[data-testid="draw-toggle-closed"]').trigger("click");
      expect(keptDrawing(wrapper)).toMatchObject({ objects: [{ closed: true }] });
      await wrapper.get('[data-testid="draw-grip-anchor-2"]').trigger("pointerdown", { clientX: 50, clientY: 60, pointerId: 2 });
      await wrapper.get('[data-testid="draw-point-editor"]').trigger("pointerup", { pointerId: 2 });
      await wrapper.get('[data-testid="draw-delete-point"]').trigger("click");
      expect(keptDrawing(wrapper)).toMatchObject({
        objects: [
          {
            closed: false,
            points: [
              { x: 20, y: 20 },
              { x: 80, y: 20 },
            ],
          },
        ],
      });
      expect(wrapper.get('[data-testid="draw-toggle-closed"]').attributes()).toHaveProperty("disabled");
    });

    it("draws a new path with the pen, curving where dragged, and closes it on its first point", async () => {
      const wrapper = mountCard();
      await wrapper.get('[data-testid="draw-mode-pen"]').trigger("click");
      const pen = () => wrapper.get('[data-testid="draw-pen"]');
      const click = async (x: number, y: number, pointerId: number) => {
        await pen().trigger("pointerdown", { clientX: x, clientY: y, pointerId });
        await pen().trigger("pointerup", { pointerId });
      };
      await click(10, 10, 1);
      await pen().trigger("pointerdown", { clientX: 60, clientY: 10, pointerId: 2 });
      await pen().trigger("pointermove", { clientX: 70, clientY: 10, pointerId: 2 });
      await pen().trigger("pointerup", { pointerId: 2 });
      await click(60, 60, 3);
      expect(keptDrawing(wrapper)).toMatchObject({
        objects: [
          { name: "box" },
          {
            kind: "path",
            name: "path",
            closed: false,
            points: [
              { x: 10, y: 10 },
              { x: 60, y: 10, out: { x: 10, y: 0 }, in: { x: -10, y: 0 } },
              { x: 60, y: 60 },
            ],
          },
        ],
      });
      // The press on the first point closes the shape and ends the pen at once.
      await pen().trigger("pointerdown", { clientX: 10, clientY: 10, pointerId: 4 });
      expect(keptDrawing(wrapper)).toMatchObject({ objects: [{ name: "box" }, { name: "path", closed: true }] });
      expect(wrapper.find('[data-testid="draw-pen"]').exists()).toBe(false);
    });

    it("undoes a pen press the browser cancels: the point, and a path it had just started", async () => {
      const wrapper = pathCard();
      await wrapper.get('[data-testid="draw-handles"]').trigger("pointerdown", { clientX: 50, clientY: 30, pointerId: 1 });
      await wrapper.get('[data-testid="draw-handles"]').trigger("pointerup", { pointerId: 1 });
      await wrapper.get('[data-testid="draw-mode-pen"]').trigger("click");
      await wrapper.get('[data-testid="draw-pen"]').trigger("pointerdown", { clientX: 90, clientY: 90, pointerId: 2 });
      await wrapper.get('[data-testid="draw-pen"]').trigger("pointercancel", { pointerId: 2 });
      expect(keptDrawing(wrapper)).toMatchObject({ objects: [{ name: "line", points: [{}, {}, {}] }] });
      const fresh = mountCard();
      await fresh.get('[data-testid="draw-mode-pen"]').trigger("click");
      await fresh.get('[data-testid="draw-pen"]').trigger("pointerdown", { clientX: 10, clientY: 10, pointerId: 3 });
      await fresh.get('[data-testid="draw-pen"]').trigger("pointercancel", { pointerId: 3 });
      expect(keptDrawing(fresh)).toMatchObject({ objects: [{ name: "box" }] });
      expect(keptDrawing(fresh)).toHaveProperty("objects.length", 1);
      expect(fresh.get('[data-testid="draw-hint"]').text()).not.toBe("path");
    });

    it("leaves the pen with Enter or Done, keeping what it drew", async () => {
      const wrapper = mountCard();
      await wrapper.get('[data-testid="draw-mode-pen"]').trigger("click");
      await wrapper.get('[data-testid="draw-pen"]').trigger("pointerdown", { clientX: 10, clientY: 10, pointerId: 1 });
      await wrapper.get('[data-testid="draw-pen"]').trigger("pointerup", { pointerId: 1 });
      await wrapper.get('[data-testid="draw-pen"]').trigger("keydown", { key: "Enter" });
      expect(wrapper.find('[data-testid="draw-pen"]').exists()).toBe(false);
      expect(wrapper.get('[data-testid="draw-mode-select"]').attributes("aria-pressed")).toBe("true");
      expect(keptDrawing(wrapper)).toMatchObject({ objects: [{ name: "box" }, { name: "path", points: [{ x: 10, y: 10 }] }] });
      await wrapper.get('[data-testid="draw-mode-pen"]').trigger("click");
      await wrapper.get('[data-testid="draw-pen-done"]').trigger("click");
      expect(wrapper.find('[data-testid="draw-pen"]').exists()).toBe(false);
      expect(keptDrawing(wrapper)).toHaveProperty("objects.length", 2);
    });

    it("starts a new path rather than adding to a selected closed one", async () => {
      const wrapper = mount(View, {
        props: {
          selectedResult: resultFor({
            width: 200,
            height: 100,
            objects: [
              {
                kind: "path",
                name: "shape",
                closed: true,
                points: [
                  { x: 20, y: 20 },
                  { x: 80, y: 20 },
                  { x: 50, y: 60 },
                ],
              },
            ],
          }),
          sendTextMessage: vi.fn(() => true),
        },
      });
      await wrapper.get('[data-testid="draw-handles"]').trigger("pointerdown", { clientX: 50, clientY: 30, pointerId: 1 });
      await wrapper.get('[data-testid="draw-handles"]').trigger("pointerup", { pointerId: 1 });
      await wrapper.get('[data-testid="draw-mode-pen"]').trigger("click");
      await wrapper.get('[data-testid="draw-pen"]').trigger("pointerdown", { clientX: 90, clientY: 90, pointerId: 2 });
      await wrapper.get('[data-testid="draw-pen"]').trigger("pointerup", { pointerId: 2 });
      expect(keptDrawing(wrapper)).toMatchObject({
        objects: [
          { name: "shape", points: [{}, {}, {}] },
          { name: "path", points: [{ x: 90, y: 90 }] },
        ],
      });
    });

    it("adds to the end of the selected open path, and leaves the pen with Done", async () => {
      const wrapper = pathCard();
      await wrapper.get('[data-testid="draw-handles"]').trigger("pointerdown", { clientX: 50, clientY: 30, pointerId: 1 });
      await wrapper.get('[data-testid="draw-handles"]').trigger("pointerup", { pointerId: 1 });
      await wrapper.get('[data-testid="draw-mode-pen"]').trigger("click");
      await wrapper.get('[data-testid="draw-pen"]').trigger("pointerdown", { clientX: 90, clientY: 90, pointerId: 2 });
      await wrapper.get('[data-testid="draw-pen"]').trigger("pointerup", { pointerId: 2 });
      expect(keptDrawing(wrapper)).toMatchObject({ objects: [{ name: "line", points: [{}, {}, {}, { x: 90, y: 90 }] }] });
      await wrapper.get('[data-testid="draw-pen-done"]').trigger("click");
      expect(wrapper.find('[data-testid="draw-pen"]').exists()).toBe(false);
    });
  });

  describe("the tree, align and paint", () => {
    const scene = () =>
      mount(View, {
        props: {
          selectedResult: resultFor({
            width: 200,
            height: 100,
            objects: [
              { kind: "rect", name: "a", width: 20, height: 20, x: 30, y: 30 },
              { kind: "rect", name: "b", width: 20, height: 20, x: 150, y: 70 },
              { kind: "group", name: "badge", x: 100, y: 50, children: [{ kind: "ellipse", name: "dot", rx: 5, ry: 5 }] },
            ],
          }),
          sendTextMessage: vi.fn(() => true),
        },
      });

    it("reaches an object inside a group from the list and keeps its new paint", async () => {
      const wrapper = scene();
      await wrapper.get('[data-testid="draw-row-select-2-0"]').trigger("click");
      expect(wrapper.find('[data-testid="draw-handle-move"]').exists()).toBe(false);
      expect(wrapper.get('[data-testid="draw-hint"]').text()).toBe("dot");
      await wrapper.get('[data-testid="draw-fill-none"]').setValue(true);
      expect(keptDrawing(wrapper)).toMatchObject({ objects: [{}, {}, { children: [{ name: "dot", fill: null }] }] });
    });

    it("offers align only for objects it would move", async () => {
      const wrapper = scene();
      await wrapper.get('[data-testid="draw-row-locked-1"]').trigger("click");
      await wrapper.get('[data-testid="draw-row-select-0"]').trigger("click");
      await wrapper.get('[data-testid="draw-row-select-1"]').trigger("click", { shiftKey: true });
      expect(wrapper.find('[data-testid="draw-align"]').exists()).toBe(false);
    });

    it("selects two objects with Shift on the drawing and aligns them, keeping it", async () => {
      const wrapper = scene();
      const surface = wrapper.get('[data-testid="draw-handles"]');
      await surface.trigger("pointerdown", { clientX: 30, clientY: 30, pointerId: 1 });
      await surface.trigger("pointerup", { pointerId: 1 });
      await surface.trigger("pointerdown", { clientX: 150, clientY: 70, pointerId: 2, shiftKey: true });
      await surface.trigger("pointerdown", { clientX: 150, clientY: 70, pointerId: 3, shiftKey: true });
      expect(wrapper.find('[data-testid="draw-align"]').exists()).toBe(false);
      await surface.trigger("pointerdown", { clientX: 150, clientY: 70, pointerId: 4, shiftKey: true });
      await wrapper.get('[data-testid="draw-align-top"]').trigger("click");
      expect(keptDrawing(wrapper)).toMatchObject({ objects: [{ name: "a", y: 30 }, { name: "b", y: 30, x: 150 }, {}] });
      expect(wrapper.find('[data-testid="draw-paint"]').exists()).toBe(false);
    });

    it("renames, numbering only the renamed object on a clash, and moves an object in the stack", async () => {
      const wrapper = scene();
      await wrapper.get('[data-testid="draw-row-select-0"]').trigger("click");
      await wrapper.get("#draw-name").setValue("b");
      expect(keptDrawing(wrapper)).toMatchObject({ objects: [{ name: "b 2" }, { name: "b" }, {}] });
      await wrapper.get('[data-testid="draw-move-up"]').trigger("click");
      expect(keptDrawing(wrapper)).toMatchObject({ objects: [{ name: "b" }, { name: "b 2" }, {}] });
      expect(wrapper.get('[data-testid="draw-row-select-1"]').attributes("aria-pressed")).toBe("true");
      await wrapper.get('[data-testid="draw-row-visible-1"]').trigger("click");
      expect(keptDrawing(wrapper)).toMatchObject({ objects: [{}, { name: "b 2", visible: false }, {}] });
    });
  });
});
