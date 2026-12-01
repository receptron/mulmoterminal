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
});
