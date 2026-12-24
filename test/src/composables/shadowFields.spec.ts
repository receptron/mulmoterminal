// A field inside a plugin's shadow root, as the page sees it.
import { afterEach, beforeEach, expect, it } from "vitest";
import { activeField, closestAcrossRoots, originOf } from "../../../src/composables/shadowFields";

const nested = (parent: Element): HTMLInputElement => {
  const outer = parent.appendChild(document.createElement("div")).attachShadow({ mode: "open" });
  const inner = outer.appendChild(document.createElement("div")).attachShadow({ mode: "open" });
  return inner.appendChild(document.createElement("input"));
};
let tile: HTMLElement;

beforeEach(() => {
  tile = document.body.appendChild(document.createElement("div"));
  tile.dataset.uid = "3";
});
afterEach(() => tile.remove());

it("is what has the focus, however deep", () => {
  const field = nested(tile);
  field.focus();
  expect(activeField()).toBe(field);
  field.blur();
  expect(activeField()).toBe(document.body);
});

it("is where its events began", () => {
  const field = nested(tile);
  const seen: (EventTarget | null)[] = [];
  const hear = (event: Event): void => void seen.push(event.target, originOf(event));
  window.addEventListener("input", hear);
  field.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
  window.removeEventListener("input", hear);
  expect(seen).toEqual([tile.firstElementChild, field]);
});

it("is in the tile its plugin is in, and in none outside the tiles", () => {
  expect(closestAcrossRoots(nested(tile), "[data-uid]")).toBe(tile);
  expect(closestAcrossRoots(tile, "[data-uid]")).toBe(tile);
  const outside = document.body.appendChild(document.createElement("div"));
  expect(closestAcrossRoots(nested(outside), "[data-uid]")).toBeNull();
  outside.remove();
});
