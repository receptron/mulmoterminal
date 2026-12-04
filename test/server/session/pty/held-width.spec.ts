// @vitest-environment node
import { describe, expect, it } from "vitest";
import { holdsWidth, resizeDecision, type PtySize } from "../../../../server/session/pty/held-width.js";
import { seededRandom } from "../../../helpers/seededRandom.js";

const size = (cols: number, rows: number): PtySize => ({ cols, rows });

describe("resizeDecision", () => {
  it("applies any size at once while the agent is not in a turn", () => {
    expect(resizeDecision(false, size(92, 30), size(150, 40))).toEqual({ apply: size(150, 40), held: null });
  });

  it("applies the size at once when the pty's size is not known", () => {
    expect(resizeDecision(true, null, size(150, 40))).toEqual({ apply: size(150, 40), held: null });
  });

  it("applies a height-only change at once during a turn", () => {
    expect(resizeDecision(true, size(92, 30), size(92, 41))).toEqual({ apply: size(92, 41), held: null });
  });

  it("holds a new width during a turn, and applies its height at the width the pty has", () => {
    expect(resizeDecision(true, size(92, 30), size(150, 40))).toEqual({ apply: size(92, 40), held: size(150, 40) });
  });

  it("holds nothing once a request comes back to the width the pty has", () => {
    expect(resizeDecision(true, size(92, 40), size(92, 30))).toEqual({ apply: size(92, 30), held: null });
  });

  // Over generated sequences of requests and turn boundaries: the pty's width never moves inside a
  // turn, and once the turn ends (the held size applied) the pty has the size asked for last.
  it("never moves the width inside a turn, and ends each turn at the size asked for last", () => {
    const SEED = 2943;
    const random = seededRandom(SEED);
    let checkedTurns = 0;
    Array.from({ length: 300 }).forEach(() => {
      let applied = size(80 + random.below(100), 20 + random.below(30));
      let held: PtySize | null = null;
      let lastAsked = applied;
      const widthAtStart = applied.cols;
      Array.from({ length: 1 + random.below(8) }).forEach(() => {
        lastAsked = size(random.pick([applied.cols, 60 + random.below(140)]), 20 + random.below(30));
        const decision = resizeDecision(true, applied, lastAsked);
        applied = decision.apply;
        held = decision.held;
        expect(applied.cols).toBe(widthAtStart);
        expect(applied.rows).toBe(lastAsked.rows);
      });
      const afterTurn = held ?? applied;
      expect(afterTurn).toEqual(lastAsked);
      checkedTurns += 1;
    });
    expect(checkedTurns).toBe(300);
  });
});

describe("holdsWidth", () => {
  it("holds during a turn", () => {
    expect(holdsWidth({ working: true })).toBe(true);
    expect(holdsWidth({ working: true, waiting: false, event: "Notification" })).toBe(true);
  });

  it("does not hold outside a turn, or for a session with no activity yet", () => {
    expect(holdsWidth(undefined)).toBe(false);
    expect(holdsWidth({})).toBe(false);
    expect(holdsWidth({ working: false, waiting: true, event: "Notification" })).toBe(false);
  });

  it("does not hold while the turn is stopped on a question or permission dialog", () => {
    expect(holdsWidth({ working: true, waiting: true, event: "Notification" })).toBe(false);
  });

  it("holds while waiting means anything but a dialog (an unread mark, an unlabelled wait)", () => {
    expect(holdsWidth({ working: true, waiting: true, event: "Stop" })).toBe(true);
    expect(holdsWidth({ working: true, waiting: true, event: null })).toBe(true);
    expect(holdsWidth({ working: true, waiting: true })).toBe(true);
  });
});
