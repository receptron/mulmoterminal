import { afterEach, describe, expect, it, vi } from "vitest";
import { effectScope, ref } from "vue";
import { pageDialogInReach, useDialogInReach } from "../../../src/composables/dialogInReach";

const ON_SCREEN = { left: 100, top: 100, width: 300, height: 200 };
const scopes: ReturnType<typeof effectScope>[] = [];

const followed = (wanted = ref(true)) => {
  const scope = effectScope();
  scopes.push(scope);
  return scope.run(() => useDialogInReach(wanted)) ?? ref(null);
};
// jsdom lays nothing out.
const dialogAt = (box: typeof ON_SCREEN) => {
  const dialog = document.createElement("div");
  dialog.setAttribute("aria-modal", "true");
  dialog.getBoundingClientRect = () => new DOMRect(box.left, box.top, box.width, box.height);
  return dialog;
};
const settled = () => new Promise((resolve) => setTimeout(resolve, 0));

afterEach(() => {
  scopes.splice(0).forEach((scope) => scope.stop());
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

describe("a dialog the user can answer", () => {
  it("is one on the screen, from when it opens to when it closes", async () => {
    const found = followed();
    expect(found.value).toBe(false);
    const dialog = dialogAt(ON_SCREEN);
    document.body.append(dialog);
    await settled();
    expect(found.value).toBe(true);
    dialog.remove();
    await settled();
    expect(found.value).toBe(false);
  });

  it("is found when it was open before", () => {
    document.body.append(dialogAt(ON_SCREEN));
    expect(followed().value).toBe(true);
  });

  it.each([
    ["parked to the left", { ...ON_SCREEN, left: -99999 }],
    ["above", { ...ON_SCREEN, top: -200 }],
    ["to the right", { ...ON_SCREEN, left: window.innerWidth }],
    ["below", { ...ON_SCREEN, top: window.innerHeight }],
    ["in a hidden screen", { left: 0, top: 0, width: 0, height: 0 }],
  ])("is not one %s", (_where, box) => {
    document.body.append(dialogAt(box));
    expect(followed().value).toBe(false);
  });

  it.each(["class", "style", "inert"])("is looked for again when a part of the page changes its %s", async (attribute) => {
    const part = document.createElement("div");
    const box = { ...ON_SCREEN };
    const dialog = dialogAt(box);
    dialog.getBoundingClientRect = () => new DOMRect(box.left, box.top, box.width, box.height);
    part.append(dialog);
    document.body.append(part);
    const found = followed();
    expect(found.value).toBe(true);
    if (attribute !== "inert") box.left = -99999;
    part.setAttribute(attribute, "");
    await settled();
    expect(found.value).toBe(false);
    box.left = ON_SCREEN.left;
    part.removeAttribute(attribute);
    await settled();
    expect(found.value).toBe(true);
  });

  it.each(["scroll", "resize"])("is looked for again on a %s, which changes nothing in the page", (event) => {
    const strip = document.createElement("div");
    const box = { ...ON_SCREEN };
    const dialog = dialogAt(box);
    dialog.getBoundingClientRect = () => new DOMRect(box.left, box.top, box.width, box.height);
    strip.append(dialog);
    document.body.append(strip);
    const found = followed();
    const target = event === "scroll" ? strip : window;
    box.left = -400;
    target.dispatchEvent(new Event(event));
    expect(found.value).toBe(false);
    box.left = ON_SCREEN.left;
    target.dispatchEvent(new Event(event));
    expect(found.value).toBe(true);
  });

  it("is looked for only while it is asked for", async () => {
    const wanted = ref(false);
    const look = vi.spyOn(document, "querySelectorAll");
    const found = followed(wanted);
    document.body.append(dialogAt(ON_SCREEN));
    await settled();
    expect(look).not.toHaveBeenCalled();
    wanted.value = true;
    await settled();
    expect(found.value).toBe(true);
    wanted.value = false;
    await settled();
    look.mockClear();
    document.body.replaceChildren();
    window.dispatchEvent(new Event("scroll"));
    await settled();
    expect(look).not.toHaveBeenCalled();
  });
});

describe("a dialog that covers the page", () => {
  it("is one on the screen, only while it is open", () => {
    expect(pageDialogInReach()).toBe(false);
    const dialog = dialogAt(ON_SCREEN);
    document.body.append(dialog);
    expect(pageDialogInReach()).toBe(true);
    dialog.remove();
    expect(pageDialogInReach()).toBe(false);
  });

  it("is not one the user cannot see", () => {
    document.body.append(dialogAt({ ...ON_SCREEN, left: -99999 }));
    expect(pageDialogInReach()).toBe(false);
  });

  it("is not one that covers a single cell, but is found beside it", () => {
    const inCell = dialogAt(ON_SCREEN);
    inCell.dataset.covers = "cell";
    document.body.append(inCell);
    expect(pageDialogInReach()).toBe(false);
    document.body.append(dialogAt(ON_SCREEN));
    expect(pageDialogInReach()).toBe(true);
  });
});
