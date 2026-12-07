import { describe, it, expect } from "vitest";
import { transportActionOf, type TransportKey } from "../../../plugins/editVideo/transportKeys";

const press = (key: string, extra: Partial<TransportKey> = {}): TransportKey => ({
  key,
  metaKey: false,
  ctrlKey: false,
  altKey: false,
  inField: false,
  onControl: false,
  ...extra,
});

describe("transportActionOf", () => {
  it.each([
    [" ", { kind: "toggle" }],
    ["j", { kind: "shuttle", direction: -1 }],
    ["k", { kind: "shuttle", direction: 0 }],
    ["l", { kind: "shuttle", direction: 1 }],
    ["J", { kind: "shuttle", direction: -1 }],
    ["L", { kind: "shuttle", direction: 1 }],
    ["ArrowLeft", { kind: "frame", direction: -1 }],
    ["ArrowRight", { kind: "frame", direction: 1 }],
    ["i", { kind: "markIn" }],
    ["o", { kind: "markOut" }],
    ["I", { kind: "markIn" }],
    ["Delete", { kind: "cutMarked" }],
    ["Backspace", { kind: "cutMarked" }],
  ])("maps %j", (key, action) => {
    expect(transportActionOf(press(key))).toEqual(action);
  });

  it.each(["a", "Enter", "Escape", "ArrowUp", "Tab", "", "jj"])("ignores %j", (key) => {
    expect(transportActionOf(press(key))).toBeNull();
  });

  it("leaves typing alone: no key acts in a field", () => {
    expect([" ", "j", "l", "i", "Delete", "Backspace", "ArrowLeft"].map((key) => transportActionOf(press(key, { inField: true })))).toEqual(
      Array(7).fill(null),
    );
  });

  it("leaves Space and the arrows to a focused control, but not the letters or Delete", () => {
    const onControl = { onControl: true };
    expect(transportActionOf(press(" ", onControl))).toBeNull();
    expect(transportActionOf(press("ArrowLeft", onControl))).toBeNull();
    expect(transportActionOf(press("ArrowRight", onControl))).toBeNull();
    expect(transportActionOf(press("l", onControl))).toEqual({ kind: "shuttle", direction: 1 });
    expect(transportActionOf(press("Delete", onControl))).toEqual({ kind: "cutMarked" });
  });

  it.each([{ metaKey: true }, { ctrlKey: true }, { altKey: true }])("leaves a press with %j to the browser and undo", (modifier) => {
    expect(transportActionOf(press("l", modifier))).toBeNull();
    expect(transportActionOf(press(" ", modifier))).toBeNull();
    expect(transportActionOf(press("Backspace", modifier))).toBeNull();
  });
});
