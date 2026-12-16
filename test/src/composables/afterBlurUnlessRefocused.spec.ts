// #4097: a blur caused by the grid moving a tile is followed by the sort rule giving focus back; only a
// blur the user meant (focus stays elsewhere) acts.
import { describe, it, expect, vi, afterEach } from "vitest";
import { nextTick } from "vue";
import { afterBlurUnlessRefocused } from "../../../src/composables/afterBlurUnlessRefocused";

const input = (): HTMLInputElement => {
  const el = document.createElement("input");
  document.body.appendChild(el);
  return el;
};

describe("afterBlurUnlessRefocused", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("acts once the patch settles when focus stayed away", async () => {
    const el = input();
    const onLeft = vi.fn();
    afterBlurUnlessRefocused(el, onLeft);
    expect(onLeft).not.toHaveBeenCalled();
    await nextTick();
    expect(onLeft).toHaveBeenCalledTimes(1);
  });

  it("does nothing when focus came back to the same element", async () => {
    const el = input();
    const onLeft = vi.fn();
    afterBlurUnlessRefocused(el, onLeft);
    el.focus();
    await nextTick();
    expect(onLeft).not.toHaveBeenCalled();
  });

  it("acts when focus went to another element", async () => {
    const el = input();
    const other = input();
    const onLeft = vi.fn();
    afterBlurUnlessRefocused(el, onLeft);
    other.focus();
    await nextTick();
    expect(onLeft).toHaveBeenCalledTimes(1);
  });

  it("acts when there is no element to come back to", async () => {
    const onLeft = vi.fn();
    afterBlurUnlessRefocused(null, onLeft);
    await nextTick();
    expect(onLeft).toHaveBeenCalledTimes(1);
  });
});
