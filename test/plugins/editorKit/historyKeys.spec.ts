import { describe, expect, it } from "vitest";
import { historyStepOf, isTypingTarget, pressFocusesItself, type HistoryKey } from "../../../plugins/editorKit/historyKeys";

const press = (over: Partial<HistoryKey>): HistoryKey => ({
  key: "z",
  metaKey: false,
  ctrlKey: false,
  shiftKey: false,
  altKey: false,
  inField: false,
  ...over,
});

describe("historyStepOf", () => {
  it.each([
    ["Cmd+Z", press({ metaKey: true }), "undo"],
    ["Ctrl+Z", press({ ctrlKey: true }), "undo"],
    ["Cmd+Shift+Z", press({ metaKey: true, shiftKey: true, key: "Z" }), "redo"],
    ["Ctrl+Shift+Z", press({ ctrlKey: true, shiftKey: true, key: "Z" }), "redo"],
    ["Ctrl+Y", press({ ctrlKey: true, key: "y" }), "redo"],
  ] as const)("%s is %s", (_, key, step) => {
    expect(historyStepOf(key)).toBe(step);
  });

  it.each([
    ["Z alone", press({})],
    ["Cmd+Z in a field", press({ metaKey: true, inField: true })],
    ["Cmd+Alt+Z", press({ metaKey: true, altKey: true })],
    ["Cmd+Y (not redo on a Mac)", press({ metaKey: true, key: "y" })],
    ["Ctrl+Shift+Y", press({ ctrlKey: true, shiftKey: true, key: "Y" })],
    ["Ctrl+X", press({ ctrlKey: true, key: "x" })],
  ] as const)("%s asks for nothing", (_, key) => {
    expect(historyStepOf(key)).toBeNull();
  });
});

describe("isTypingTarget", () => {
  it("is true for the elements that take typing", () => {
    expect(["input", "textarea", "select"].map((tag) => isTypingTarget(document.createElement(tag)))).toEqual([true, true, true]);
    const editable = document.createElement("div");
    editable.setAttribute("contenteditable", "true");
    document.body.append(editable);
    expect(isTypingTarget(editable)).toBe(true);
    editable.remove();
  });

  it("is false for anything else", () => {
    expect(isTypingTarget(document.createElement("button"))).toBe(false);
    expect(isTypingTarget(null)).toBe(false);
  });
});

describe("pressFocusesItself", () => {
  it("is true inside a control that takes focus", () => {
    const button = document.createElement("button");
    const icon = document.createElement("span");
    button.append(icon);
    expect(pressFocusesItself(icon)).toBe(true);
    expect(pressFocusesItself(document.createElement("input"))).toBe(true);
    const tabbable = document.createElement("div");
    tabbable.setAttribute("tabindex", "0");
    expect(pressFocusesItself(tabbable)).toBe(true);
  });

  it("is false on a surface, inside the card (tabindex -1) or not", () => {
    const card = document.createElement("div");
    card.setAttribute("tabindex", "-1");
    const surface = document.createElement("div");
    card.append(surface);
    expect(pressFocusesItself(surface)).toBe(false);
    expect(pressFocusesItself(card)).toBe(false);
    expect(pressFocusesItself(null)).toBe(false);
  });
});
