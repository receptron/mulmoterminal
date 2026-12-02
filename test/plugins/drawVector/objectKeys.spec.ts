import { describe, it, expect } from "vitest";
import { objectKeyAction, type ObjectKey } from "../../../plugins/drawVector/objectKeys";

const press = (over: Partial<ObjectKey>): ObjectKey => ({ key: "Delete", metaKey: false, ctrlKey: false, altKey: false, inField: false, ...over });

describe("objectKeyAction", () => {
  it.each([
    ["Delete", press({}), "remove"],
    ["Backspace", press({ key: "Backspace" }), "remove"],
    ["Cmd+D", press({ key: "d", metaKey: true }), "duplicate"],
    ["Ctrl+D", press({ key: "D", ctrlKey: true }), "duplicate"],
  ] as const)("%s is %s", (_, key, action) => {
    expect(objectKeyAction(key)).toBe(action);
  });

  it.each([
    ["Delete in a field", press({ inField: true })],
    ["Cmd+Backspace", press({ key: "Backspace", metaKey: true })],
    ["D alone", press({ key: "d" })],
    ["Alt+Delete", press({ altKey: true })],
    ["Cmd+Alt+D", press({ key: "d", metaKey: true, altKey: true })],
  ] as const)("%s does nothing", (_, key) => {
    expect(objectKeyAction(key)).toBeNull();
  });
});
