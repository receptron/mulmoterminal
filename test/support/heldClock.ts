// `performance.now()` held still, for a test whose outcome hangs on how little time passes between two events: on a busy
// machine the process can be held up between them for longer than the window under test.
import { onTestFinished, vi } from "vitest";

/** Past any window measured from zero, which is where "never happened" is recorded. */
const HELD_AT_MS = 1_000_000;

/** Holds the clock until the test ends. Time passes only through `advance`. */
export function holdClock(): { advance: (ms: number) => void } {
  let nowMs = HELD_AT_MS;
  const held = vi.spyOn(performance, "now").mockImplementation(() => nowMs);
  onTestFinished(() => held.mockRestore());
  return {
    advance: (ms) => {
      nowMs += ms;
    },
  };
}
