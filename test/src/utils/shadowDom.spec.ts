// A plugin's view is in a shadow root, which the document's own lookups do not see into.
import { afterEach, expect, it } from "vitest";
import { closestThroughShadow, containsThroughShadow, innermostFocused } from "../../../src/utils/shadowDom";

const nested = (): { outer: Element; field: HTMLElement } => {
  document.body.innerHTML = '<section data-outer><div class="host"></div></section><aside></aside>';
  const outer = document.querySelector("section");
  const host = document.querySelector(".host");
  if (!outer || !host) throw new Error("no host");
  const shadow = host.attachShadow({ mode: "open" });
  shadow.innerHTML = '<div data-middle><div class="inner"></div></div>';
  const deeper = shadow.querySelector(".inner")?.attachShadow({ mode: "open" });
  if (!deeper) throw new Error("no inner host");
  const field = deeper.appendChild(document.createElement("textarea"));
  return { outer, field };
};
afterEach(() => (document.body.innerHTML = ""));

it("finds the nearest ancestor out of each shadow root in turn", () => {
  const { outer, field } = nested();
  expect(closestThroughShadow(field, "[data-outer]")).toBe(outer);
  expect(closestThroughShadow(field, "[data-middle]")?.hasAttribute("data-middle")).toBe(true);
  expect(closestThroughShadow(field, "textarea")).toBe(field);
  expect(closestThroughShadow(field, "aside")).toBeNull();
});

it("tells what is inside from what is beside", () => {
  const { outer, field } = nested();
  expect(outer.contains(field)).toBe(false);
  expect(containsThroughShadow(outer, field)).toBe(true);
  const beside = document.querySelector("aside");
  expect(beside && containsThroughShadow(beside, field)).toBe(false);
});

it("finds the element with the keyboard behind its hosts", () => {
  const { field } = nested();
  field.focus();
  expect(document.activeElement).not.toBe(field);
  expect(document.activeElement && innermostFocused(document.activeElement)).toBe(field);
  expect(innermostFocused(document.body)).toBe(document.body);
});
