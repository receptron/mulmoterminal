// @vitest-environment jsdom
import { describe, it, expect } from "vitest";
import { pressedControl, pressing } from "../../../src/composables/pressedControl";

const press = (ask: () => void): HTMLElement => {
  const control = document.createElement("button");
  control.append(document.createElement("span"));
  control.addEventListener("click", (event) => pressing(event, ask));
  control.querySelector("span")?.click();
  return control;
};

describe("the pressed control", () => {
  it("is the one the press is handled on, while it is handled", () => {
    const seen: (EventTarget | null)[] = [];
    const control = press(() => seen.push(pressedControl()));
    expect(seen).toEqual([control]);
    expect(pressedControl()).toBeNull();
  });

  it("is none after a press that failed", () => {
    const event = new Event("click");
    expect(() =>
      pressing(event, () => {
        throw new Error("refused");
      }),
    ).toThrow("refused");
    expect(pressedControl()).toBeNull();
  });
});
