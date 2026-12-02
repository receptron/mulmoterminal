import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mount } from "@vue/test-utils";
import { defineComponent, h, isProxy, ref } from "vue";
import { measurableBox, pointerOn, usePointerDrag } from "../../../plugins/editorKit/pointerDrag";

const elementWithBox = (box: DOMRect): Element => {
  const element = document.createElement("div");
  vi.spyOn(element, "getBoundingClientRect").mockReturnValue(box);
  return element;
};

describe("measurableBox", () => {
  it("is the element's box when it has an area", () => {
    const box = DOMRect.fromRect({ x: 10, y: 20, width: 200, height: 100 });
    expect(measurableBox(elementWithBox(box))).toBe(box);
  });

  // Each element is made inside its test: a spy made while collecting would be restored before it ran.
  it.each([
    ["no element", () => null],
    ["an undefined element", () => undefined],
    ["no width", () => elementWithBox(DOMRect.fromRect({ width: 0, height: 100 }))],
    ["no height", () => elementWithBox(DOMRect.fromRect({ width: 200, height: 0 }))],
  ])("is null for %s", (_label, element) => {
    expect(measurableBox(element())).toBeNull();
  });
});

describe("pointerOn", () => {
  // Made per test: each test's mocks are restored after it.
  const shown = () => elementWithBox(DOMRect.fromRect({ x: 10, y: 20, width: 200, height: 100 }));

  it("maps the pointer into the surface's own units, and says how many units a screen pixel is", () => {
    expect(pointerOn(shown(), { clientX: 110, clientY: 70 }, 400, 200)).toEqual({ point: { x: 200, y: 100 }, unitsPerPixel: 2 });
    expect(pointerOn(shown(), { clientX: 10, clientY: 20 }, 400, 200)?.point).toEqual({ x: 0, y: 0 });
  });

  it("reaches past the surface when the pointer is outside it", () => {
    expect(pointerOn(shown(), { clientX: 0, clientY: 220 }, 400, 200)?.point).toEqual({ x: -20, y: 400 });
  });

  it("scales each axis by its own side", () => {
    expect(pointerOn(shown(), { clientX: 210, clientY: 120 }, 100, 300)).toEqual({ point: { x: 100, y: 300 }, unitsPerPixel: 0.5 });
  });

  it("is null when the element cannot be measured", () => {
    expect(pointerOn(null, { clientX: 1, clientY: 1 }, 400, 200)).toBeNull();
    expect(pointerOn(elementWithBox(DOMRect.fromRect({ width: 0, height: 0 })), { clientX: 1, clientY: 1 }, 400, 200)).toBeNull();
  });
});

type Drag = { pointerId: number; start: { x: number } };

// A host that wires the composable the way the handle components do, and exposes what it returns.
function host(onCommit = vi.fn(), onRestore = vi.fn()) {
  const drag = ref<Drag | null>(null);
  const api: { value?: ReturnType<typeof usePointerDrag<Drag>> } = {};
  const Host = defineComponent({
    setup() {
      api.value = usePointerDrag(drag, onCommit);
      return () => h("div", { "data-testid": "surface" });
    },
  });
  const wrapper = mount(Host, { attachTo: document.body });
  const controls = api.value;
  if (!controls) throw new Error("not set up");
  return { wrapper, drag, controls, onCommit, onRestore };
}

const pointer = (type: string, pointerId: number, target?: Element) => {
  const event = new PointerEvent(type, { pointerId });
  if (target) Object.defineProperty(event, "currentTarget", { value: target });
  return event;
};

const originalCapture = Element.prototype.setPointerCapture;
beforeEach(() => {
  Object.defineProperty(Element.prototype, "setPointerCapture", { value: vi.fn(), configurable: true });
});
afterEach(() => {
  Object.defineProperty(Element.prototype, "setPointerCapture", { value: originalCapture, configurable: true });
  vi.restoreAllMocks();
});

describe("usePointerDrag", () => {
  it("takes the pointer that pressed an element, and only that one owns the drag", () => {
    const { wrapper, drag, controls } = host();
    const surface = wrapper.get('[data-testid="surface"]').element;
    controls.begin(pointer("pointerdown", 1, surface), { pointerId: 1, start: { x: 5 } });
    expect(surface.setPointerCapture).toHaveBeenCalledWith(1);
    expect(drag.value?.start).toEqual({ x: 5 });
    expect(controls.owns(pointer("pointermove", 1))).toBe(true);
    expect(controls.owns(pointer("pointermove", 2))).toBe(false);
  });

  it("keeps what the drag holds reactive, as the caller's own ref makes it", () => {
    const { wrapper, drag, controls } = host();
    controls.begin(pointer("pointerdown", 1, wrapper.element), { pointerId: 1, start: { x: 5 } });
    expect(isProxy(drag.value?.start)).toBe(true);
  });

  it("ignores a second press while a drag is going, and a press not on an element", () => {
    const { wrapper, drag, controls } = host();
    controls.begin(pointer("pointerdown", 1), { pointerId: 1, start: { x: 0 } });
    expect(drag.value).toBeNull();
    controls.begin(pointer("pointerdown", 1, wrapper.element), { pointerId: 1, start: { x: 1 } });
    controls.begin(pointer("pointerdown", 2, wrapper.element), { pointerId: 2, start: { x: 2 } });
    expect(drag.value).toEqual({ pointerId: 1, start: { x: 1 } });
  });

  it("ends and commits only for the pointer that owns the drag", () => {
    const { wrapper, drag, controls, onCommit } = host();
    controls.end(pointer("pointerup", 1));
    controls.begin(pointer("pointerdown", 1, wrapper.element), { pointerId: 1, start: { x: 1 } });
    controls.end(pointer("pointerup", 2));
    expect(onCommit).not.toHaveBeenCalled();
    controls.end(pointer("pointerup", 1));
    expect(drag.value).toBeNull();
    expect(onCommit).toHaveBeenCalledTimes(1);
  });

  it("on a cancel restores where the drag started, then commits, with the drag already over", () => {
    const { wrapper, drag, controls, onCommit } = host();
    const order: string[] = [];
    onCommit.mockImplementation(() => order.push("commit"));
    controls.begin(pointer("pointerdown", 1, wrapper.element), { pointerId: 1, start: { x: 7 } });
    controls.cancel(pointer("pointercancel", 2), () => order.push("wrong pointer"));
    controls.cancel(pointer("pointercancel", 1), ({ start }) => order.push(`restore ${start.x} ${drag.value === null}`));
    expect(order).toEqual(["restore 7 true", "commit"]);
  });

  it("commits what was dragged when unmounted mid-drag, and nothing when idle", () => {
    const busy = host();
    busy.controls.begin(pointer("pointerdown", 1, busy.wrapper.element), { pointerId: 1, start: { x: 1 } });
    busy.wrapper.unmount();
    expect(busy.onCommit).toHaveBeenCalledTimes(1);
    expect(busy.drag.value).toBeNull();
    const idle = host();
    idle.wrapper.unmount();
    expect(idle.onCommit).not.toHaveBeenCalled();
  });
});
