// @vitest-environment node
// Text the host typed and did not see submitted holds back what the host sends by itself (#4264).
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { promptCounts } from "../../../server/session/registry.js";
import { LEFT_TEXT_HOLD_MS, noteBox, textLeftInBox } from "../../../server/session/left-in-box.js";
import { forgetUserInputClock, noteInput, noteOtherWrite } from "../../../server/session/write-to-session.js";

const ID = "11111111-2222-4333-8444-555555555564";

beforeEach(() => {
  vi.useFakeTimers();
  vi.advanceTimersByTime(60_000);
  noteBox(ID, true);
  vi.advanceTimersByTime(1000);
});
afterEach(() => {
  noteBox(ID, false);
  promptCounts.delete(ID);
  forgetUserInputClock(ID);
  vi.useRealTimers();
});

it("holds from the paste on, for that session alone", () => {
  expect(textLeftInBox(ID)).toBe(true);
  expect(textLeftInBox("another")).toBe(false);
});

it.each([
  ["its Enter was confirmed", () => noteBox(ID, false)],
  ["it is long ago", () => void vi.advanceTimersByTime(LEFT_TEXT_HOLD_MS)],
])("no longer holds once %s", (_what, happen) => {
  happen();
  expect(textLeftInBox(ID)).toBe(false);
});

// Neither says that this text is gone: the keys may have gone to a pane beside the agent's, the prompt may be the message before.
it.each([
  ["a key of the user's", () => noteInput(ID, "x")],
  ["a prompt the agent reports", () => void promptCounts.set(ID, 1)],
  ["another write", () => noteOtherWrite(ID)],
])("still holds after %s, up to the end of its time", (_what, happen) => {
  happen();
  vi.advanceTimersByTime(LEFT_TEXT_HOLD_MS - 1001);
  expect(textLeftInBox(ID)).toBe(true);
});
