// `performance.now()` held still, for a test whose outcome hangs on how little time passes between two events: on a busy
// machine the process can be held up between them for longer than the window under test.
import { onTestFinished, vi } from "vitest";

/** Holds the clock until the test ends. Time passes only through `advance`. Held at the real time: a moment recorded under it
 *  must not lie in the future for the tests after this one. Whole, so that whole advances add up exactly. */
export function holdClock(): { advance: (ms: number) => void } {
  let nowMs = Math.floor(performance.now());
  const held = vi.spyOn(performance, "now").mockImplementation(() => nowMs);
  onTestFinished(() => held.mockRestore());
  return {
    advance: (ms) => {
      nowMs += ms;
    },
  };
}
