import { describe, it, expect } from "vitest";
import { MAX_SHUTTLE_RATE, nextShuttleRate, rewoundTime } from "../../../plugins/editVideo/shuttle";

describe("nextShuttleRate", () => {
  it("starts at normal speed in the direction pressed", () => {
    expect(nextShuttleRate(0, 1)).toBe(1);
    expect(nextShuttleRate(0, -1)).toBe(-1);
  });

  it("doubles while already going that way, up to the most", () => {
    const pressed = (direction: -1 | 1, times: number) => Array.from({ length: times }).reduce<number>((rate) => nextShuttleRate(rate, direction), 0);
    expect([1, 2, 3, 4, 5].map((times) => pressed(1, times))).toEqual([1, 2, 4, MAX_SHUTTLE_RATE, MAX_SHUTTLE_RATE]);
    expect([1, 2, 3, 4].map((times) => pressed(-1, times))).toEqual([-1, -2, -4, -MAX_SHUTTLE_RATE]);
  });

  it("turns round at normal speed, however fast it was going the other way", () => {
    expect(nextShuttleRate(4, -1)).toBe(-1);
    expect(nextShuttleRate(-2, 1)).toBe(1);
  });

  it("stops on K from any rate", () => {
    expect([-4, -1, 0, 1, 4].map((rate) => nextShuttleRate(rate, 0))).toEqual([0, 0, 0, 0, 0]);
  });
});

describe("rewoundTime", () => {
  it("goes back by the time passed times the rate", () => {
    expect(rewoundTime(10, -2, 0.5)).toBe(9);
    expect(rewoundTime(10, 2, 0.5)).toBe(9);
  });

  it("stops at the edit's start", () => {
    expect(rewoundTime(0.3, -4, 1)).toBe(0);
  });

  it("does not move forward for a clock that went backwards", () => {
    expect(rewoundTime(5, -1, -3)).toBe(5);
  });
});
