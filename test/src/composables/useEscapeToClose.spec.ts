// Escape closes what is in front, and a full-screen view only when nothing is (Escape in a dialog over it).
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { mount, type VueWrapper } from "@vue/test-utils";
import { defineComponent, ref } from "vue";
import { resetImeComposition } from "../../../src/composables/imeComposition";
import { SAFARI_IME_RACE_WINDOW_MS } from "../../../src/composables/useImeAwareEnter";
import { useEscapeToClose } from "../../../src/composables/useEscapeToClose";

const close = vi.fn();
const isOpen = ref(true);
let wrapper: VueWrapper;
beforeEach(() => {
  close.mockReset();
  isOpen.value = true;
  wrapper = mount(
    defineComponent({
      setup: () => useEscapeToClose(isOpen, close),
      template: '<section><input id="search"><div role="dialog"><input id="in-dialog"></div><div id="plugin"></div></section>',
    }),
    { attachTo: document.body },
  );
  const plugin = wrapper.get("#plugin").element.attachShadow({ mode: "open" });
  plugin.innerHTML = '<input id="table"><div role="dialog"><form><input id="record"></form></div><input data-testid="feeds-add-url" id="feed">';
});
afterEach(() => {
  wrapper.unmount();
  resetImeComposition();
  vi.useRealTimers();
});

const find = (id: string): Element => {
  const found = document.getElementById(id) ?? wrapper.get("#plugin").element.shadowRoot?.getElementById(id);
  if (!found) throw new Error(`no ${id}`);
  return found;
};
const press = (on: Element, init: KeyboardEventInit = {}): void => {
  on.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, composed: true, ...init }));
};

it.each(["search", "table"])("closes the view from its own field: %s", (id) => {
  press(find(id));
  expect(close).toHaveBeenCalledOnce();
});

it("closes the view when nothing in it has the keyboard", () => {
  press(document.body);
  expect(close).toHaveBeenCalledOnce();
});

it.each(["in-dialog", "record", "feed"])("leaves the view when the key was for a dialog: %s", (id) => {
  press(find(id));
  expect(close).not.toHaveBeenCalled();
});

it("leaves the view when the dialog went with that same key", () => {
  const field = find("record");
  field.addEventListener("keydown", () => field.closest("[role='dialog']")?.remove());
  press(field);
  expect(close).not.toHaveBeenCalled();
});

it("leaves the view when the key takes back an input method's conversion", () => {
  press(find("search"), { isComposing: true });
  expect(close).not.toHaveBeenCalled();
});

it("leaves the view when Safari has ended the conversion just before the key, and closes it a moment later", () => {
  vi.useFakeTimers();
  const field = find("search");
  field.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true }));
  field.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true }));
  press(field);
  expect(close).not.toHaveBeenCalled();
  vi.advanceTimersByTime(SAFARI_IME_RACE_WINDOW_MS + 1);
  press(field);
  expect(close).toHaveBeenCalledOnce();
});

it("answers no other key, nor any while the view is closed", () => {
  press(find("search"), { key: "a" });
  isOpen.value = false;
  press(find("search"));
  expect(close).not.toHaveBeenCalled();
});
