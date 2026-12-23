// Which presses on a list count while its rows move by themselves (#4229).
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { mount } from "@vue/test-utils";
import { defineComponent, h, nextTick, ref, useTemplateRef } from "vue";
import { SETTLE_MS, useSettledClicks } from "../../../src/composables/useSettledClicks";

const resized = new Map<Element, () => void>();
const disconnect = vi.fn();
const pressed = vi.fn();
const [rows, isShown, isPushed] = [ref(["a", "b"]), ref(true), ref(false)];
const List = defineComponent(() => {
  const area = useTemplateRef<HTMLElement>("area");
  const { onPointerdown, onPointerup, onClick } = useSettledClicks(area, () => isPushed.value);
  return () =>
    isShown.value
      ? h(
          "div",
          {
            ref: "area",
            onPointerdownCapture: onPointerdown,
            onPointerupCapture: onPointerup,

            onClickCapture: onClick,
          },
          [h("button", { onClick: pressed }), ...rows.value.map((row, index) => h("p", { key: index }, [row]))],
        )
      : null;
});

// Vue itself passes on no event of the millisecond in which its listener was added.
const nextMillisecond = () => new Promise((resolve) => setTimeout(resolve, 5));

let list: ReturnType<typeof mount>;
const press = (at = performance.now(), detail = 1): boolean => {
  pressed.mockClear();
  const event = new MouseEvent("click", { bubbles: true, cancelable: true, detail });
  Object.defineProperty(event, "timeStamp", { value: at });
  list.get("button").element.dispatchEvent(event);
  expect(event.defaultPrevented).toBe(pressed.mock.calls.length === 0);
  return pressed.mock.calls.length > 0;
};

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["performance"] });
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe: (element: Element) => void;
      constructor(told: () => void) {
        this.observe = (element) => void resized.set(element, told);
      }
      disconnect = disconnect;
    },
  );
  [rows.value, isShown.value, isPushed.value] = [["a", "b"], true, false];
  list = mount(List);
  await nextTick();
  await nextMillisecond();
  vi.advanceTimersByTime(SETTLE_MS);
});
afterEach(() => {
  list.unmount();
  resized.clear();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("counts a press on a list that stands still", () => expect(press()).toBe(true));

it.each<[string, () => unknown]>([
  ["a row goes", () => (rows.value = ["b"])],
  ["two rows say something else, which can leave the list as tall as it was", () => (rows.value = ["b", "a"])],
  ["something above it pushes it", () => (isPushed.value = true)],
  ["its size changes, as when a figure is drawn", () => resized.get(list.element)?.()],
  ["what holds it changes its size, as when something below it goes", () => resized.get(list.element.parentElement ?? list.element)?.()],
  [
    "it appears",
    async () => {
      isShown.value = false;
      await nextTick();
      isShown.value = true;
      await nextTick();
      await nextMillisecond();
    },
  ],
])("counts none right after %s, one pressed before it and heard of late included, and all once it has settled", async (_what, move) => {
  const before = performance.now();
  vi.advanceTimersByTime(10);
  await move();
  await nextTick();
  expect([press(), press(before), press(before, 2)]).toEqual([false, false, false]);
  vi.advanceTimersByTime(SETTLE_MS - 1);
  expect(press()).toBe(false);
  vi.advanceTimersByTime(1);
  expect(press()).toBe(true);
});

const pointer = (type: "pointerdown" | "pointerup" | "pointercancel" | "click", at: number, pointerId = 1, detail = 1): Event => {
  const event = new PointerEvent(type, { bubbles: true, cancelable: true, detail, pointerId });
  Object.defineProperty(event, "timeStamp", { value: at });
  list.get("button").element.dispatchEvent(event);
  return event;
};

it("goes by when the button went down, however late it is let go or heard of", async () => {
  rows.value = ["b"];
  await nextTick();
  const movedAt = performance.now();
  vi.advanceTimersByTime(SETTLE_MS * 3);
  expect(press(movedAt + 10)).toBe(false);
  expect(press()).toBe(true);
  pressed.mockClear();
  pointer("pointerdown", movedAt + SETTLE_MS - 1);
  expect(pointer("click", movedAt + SETTLE_MS + 100).defaultPrevented).toBe(true);
  expect(pressed).not.toHaveBeenCalled();
  pointer("pointerdown", movedAt + SETTLE_MS);
  expect(pointer("click", movedAt + SETTLE_MS + 100).defaultPrevented).toBe(false);
  expect(pressed).toHaveBeenCalledTimes(1);
});

it("does not hold an earlier press that led to no click against a later click", async () => {
  rows.value = ["b"];
  await nextTick();
  const movedAt = performance.now();
  pointer("pointerdown", movedAt + 1);
  expect(pointer("click", movedAt + SETTLE_MS, -1).defaultPrevented).toBe(false);
  pointer("pointerdown", movedAt + 1);
  expect(pointer("click", movedAt + 2, -1, 0).defaultPrevented).toBe(false);
});

it.each<[string, (at: number) => unknown]>([
  ["another pointer that is taken away", (at) => [pointer("pointerdown", at, 2), pointer("pointercancel", at, 2)]],
  ["another pointer that clicks", (at) => [pointer("pointerdown", at, 2), pointer("click", at, 2)]],
  ["the keyboard", (at) => pointer("click", at, -1, 0)],
  ["the keyboard, in a browser that does not say so", (at) => press(at, 0)],
])("remembers a press through %s", async (_what, meanwhile) => {
  rows.value = ["b"];
  await nextTick();
  const movedAt = performance.now();
  pointer("pointerdown", movedAt + 100);
  meanwhile(movedAt + 200);
  pressed.mockClear();
  expect(pointer("click", movedAt + SETTLE_MS + 200).defaultPrevented).toBe(true);
  expect(pressed).not.toHaveBeenCalled();
});

it("takes the press let go last for a click that does not say which pointer made it, and only once", async () => {
  rows.value = ["b"];
  await nextTick();
  const movedAt = performance.now();
  pointer("pointerdown", movedAt + 100, 1);
  pointer("pointerdown", movedAt + SETTLE_MS + 10, 2);
  pointer("pointerup", movedAt + SETTLE_MS + 20, 2);
  expect(press(movedAt + SETTLE_MS + 20)).toBe(true);
  pointer("pointerup", movedAt + SETTLE_MS + 100, 1);
  expect(press(movedAt + SETTLE_MS + 100)).toBe(false);
  expect(press(movedAt + SETTLE_MS + 101)).toBe(true);
});

it("forgets the presses of a type once its first goes down again, and those of no other", async () => {
  rows.value = ["b"];
  await nextTick();
  const movedAt = performance.now();
  const primary = (pointerType: string, pointerId: number, at: number) => {
    const event = new PointerEvent("pointerdown", { bubbles: true, isPrimary: true, pointerType, pointerId });
    Object.defineProperty(event, "timeStamp", { value: at });
    list.get("button").element.dispatchEvent(event);
  };
  primary("mouse", 1, movedAt + 1);
  primary("touch", 2, movedAt + 1);
  primary("touch", 3, movedAt + 2);
  expect([1, 2, 3].map((id) => pointer("click", movedAt + SETTLE_MS, id).defaultPrevented)).toEqual([true, false, true]);
});

it("starts the wait again with every change", async () => {
  rows.value = ["b"];
  await nextTick();
  vi.advanceTimersByTime(SETTLE_MS - 100);
  resized.get(list.element)?.();
  vi.advanceTimersByTime(100);
  expect(press()).toBe(false);
  rows.value = ["c"];
  await nextTick();
  vi.advanceTimersByTime(SETTLE_MS - 1);
  expect(press()).toBe(false);
  vi.advanceTimersByTime(1);
  expect(press()).toBe(true);
});

it("goes by when the button went down though the list changes while it is held", async () => {
  const held = (id: number) => {
    pointer("pointerdown", performance.now(), id);
    vi.advanceTimersByTime(10);
    rows.value = [`${id}`];
  };
  held(1);
  await nextTick();
  vi.advanceTimersByTime(SETTLE_MS);
  pointer("pointerup", performance.now(), 1);
  expect(pointer("click", performance.now(), 1).defaultPrevented).toBe(true);
  held(2);
  await nextTick();
  vi.advanceTimersByTime(SETTLE_MS);
  pointer("pointerup", performance.now(), 2);
  expect(press()).toBe(false);
  expect(press()).toBe(true);
});

it("always counts the keyboard's", async () => {
  rows.value = ["b"];
  await nextTick();
  expect(press(performance.now(), 0)).toBe(true);
});

it("stops watching a list that has gone", async () => {
  disconnect.mockClear();
  const contentDisconnect = vi.spyOn(MutationObserver.prototype, "disconnect");
  isShown.value = false;
  await nextTick();
  expect(disconnect).toHaveBeenCalledTimes(1);
  expect(contentDisconnect).toHaveBeenCalledTimes(1);
  contentDisconnect.mockRestore();
});
