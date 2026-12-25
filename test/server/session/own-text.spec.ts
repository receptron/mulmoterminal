// @vitest-environment node
import { beforeEach, expect, it, vi } from "vitest";
import { awaitFirstPrompt, holdsOwnText, isFirstPromptDue } from "../../../server/session/own-text.js";
import { LEFT_TEXT_HOLD_MS } from "../../../server/session/left-in-box.js";

const ID = "11111111-2222-4333-8444-555555555555";
const held = (now: number): boolean[] => [isFirstPromptDue(ID, now), holdsOwnText(ID, now)];
beforeEach(() => {
  awaitFirstPrompt(ID, 0, () => undefined).onPromptSent();
  vi.useFakeTimers({ now: 1000 });
});

it("holds a line back until the first prompt was sent, or is not typed any more", () => {
  expect(held(1000)).toEqual([false, false]);
  const sent = vi.fn();
  const terminal = awaitFirstPrompt(ID, 5000, sent);
  expect([held(4999), held(5000)]).toEqual([
    [true, true],
    [false, false],
  ]);
  terminal.onPromptPasted();
  terminal.onPromptSent();
  expect(sent).toHaveBeenCalledTimes(1);
  expect(held(1000)).toEqual([false, false]);
});

it("holds it when the terminal was lost between the paste and the Enter, for the text is still in the box", () => {
  awaitFirstPrompt(ID, 5000, vi.fn()).onPromptPasted();
  expect([held(1000), held(5000), held(1000 + LEFT_TEXT_HOLD_MS)]).toEqual([
    [true, true],
    [false, true],
    [false, false],
  ]);
});

it("holds nothing for a prompt that has no time of its own", () => {
  awaitFirstPrompt(ID, undefined, vi.fn());
  expect(held(1000)).toEqual([false, false]);
});
