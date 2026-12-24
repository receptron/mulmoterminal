import { afterEach, expect, it } from "vitest";
import { innermostFocused } from "../../../src/utils/shadowDom";

afterEach(() => (document.body.innerHTML = ""));

it("finds the element with the keyboard behind each shadow root in turn", () => {
  const outer = document.body.appendChild(document.createElement("div")).attachShadow({ mode: "open" });
  const inner = outer.appendChild(document.createElement("div")).attachShadow({ mode: "open" });
  const field = inner.appendChild(document.createElement("textarea"));
  field.focus();
  expect(document.activeElement).not.toBe(field);
  expect(document.activeElement && innermostFocused(document.activeElement)).toBe(field);
  expect(innermostFocused(document.body)).toBe(document.body);
});
