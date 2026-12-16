// #4072: a terminal that mounts takes focus only when the user is not typing somewhere else.
import { describe, it, expect } from "vitest";
import { attachMayTakeFocus, type FocusedElementFacts } from "../../../src/composables/attachFocusRule";

const focused = (over: Partial<FocusedElementFacts>): FocusedElementFacts => ({
  tagName: "DIV",
  classNames: [],
  inputType: null,
  contentEditable: false,
  insideThisTerminal: false,
  ...over,
});

describe("attachMayTakeFocus", () => {
  it("takes focus when nothing holds it", () => {
    expect(attachMayTakeFocus(null)).toBe(true);
  });

  it.each([
    { name: "a button that turned the page", facts: focused({ tagName: "BUTTON" }) },
    { name: "a link", facts: focused({ tagName: "A" }) },
    { name: "a plain element", facts: focused({}) },
    { name: "a select", facts: focused({ tagName: "SELECT" }) },
    ...["button", "checkbox", "color", "file", "hidden", "image", "radio", "range", "reset", "submit"].map((type) => ({
      name: `an input of type ${type}`,
      facts: focused({ tagName: "INPUT", inputType: type }),
    })),
    // Its own input, focused again on a remount, is not someone else's typing.
    { name: "this terminal's own input", facts: focused({ tagName: "TEXTAREA", classNames: ["xterm-helper-textarea"], insideThisTerminal: true }) },
    { name: "a text field inside this terminal", facts: focused({ tagName: "INPUT", inputType: "text", insideThisTerminal: true }) },
  ])("takes focus from $name", ({ facts }) => {
    expect(attachMayTakeFocus(facts)).toBe(true);
  });

  it.each([
    { name: "another terminal", facts: focused({ tagName: "TEXTAREA", classNames: ["xterm-helper-textarea"] }) },
    { name: "another terminal, whatever the tag says", facts: focused({ tagName: "DIV", classNames: ["xterm-helper-textarea"] }) },
    { name: "a textarea", facts: focused({ tagName: "TEXTAREA" }) },
    { name: "a lower-case textarea tag", facts: focused({ tagName: "textarea" }) },
    { name: "an editable element", facts: focused({ contentEditable: true }) },
    { name: "an input with no type", facts: focused({ tagName: "INPUT", inputType: null }) },
    ...["text", "search", "email", "url", "tel", "password", "number", "date"].map((type) => ({
      name: `an input of type ${type}`,
      facts: focused({ tagName: "INPUT", inputType: type }),
    })),
  ])("leaves focus in $name", ({ facts }) => {
    expect(attachMayTakeFocus(facts)).toBe(false);
  });
});
