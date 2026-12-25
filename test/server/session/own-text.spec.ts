// @vitest-environment node
import { afterEach, expect, it } from "vitest";
import { holdsOwnText } from "../../../server/session/own-text.js";
import { ptys } from "../../../server/session/registry.js";

const ID = "11111111-2222-4333-8444-555555555555";
const session = (of: object): void => void ptys.set(ID, of as never);
afterEach(() => void ptys.delete(ID));

it("holds a line back until an implementer's first prompt has been typed, or is not typed any more", () => {
  expect(holdsOwnText(ID, 5)).toBe(false);
  session({});
  expect(holdsOwnText(ID, 5)).toBe(false);
  session({ typePromptUntilMs: 10 });
  expect([holdsOwnText(ID, 5), holdsOwnText(ID, 10)]).toEqual([true, false]);
  session({ typePromptUntilMs: 10, isPromptTyped: true });
  expect(holdsOwnText(ID, 5)).toBe(false);
});
