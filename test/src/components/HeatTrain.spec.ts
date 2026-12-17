import { describe, expect, it } from "vitest";
import { mount } from "@vue/test-utils";
import HeatStage from "../../../src/components/cpuHeat/HeatStage.vue";
import { HEAT_PALETTE } from "../../../src/components/cpuHeat/heatPalette";
import type { StageLevel } from "../../../src/components/cpuHeat/stageLevel";

const LEVELS: StageLevel[] = [0, 1, 2, 3, 4, 5];
const DRIVER_COUNT = 3;
const mountTrain = (level: StageLevel, animate = true) => mount(HeatStage, { props: { pattern: "train", level, palette: HEAT_PALETTE.dark, animate } });
const wheelSpins = (level: StageLevel, animate = true) => mountTrain(level, animate).findAll("animateTransform[type='rotate']").length;

describe("train heat picture", () => {
  it.each(LEVELS)("draws the locomotive on its rails at level %i, with and without motion", (level) => {
    [true, false].forEach((animate) => expect(mountTrain(level, animate).findAll("circle[r='16'][stroke-width='3']")).toHaveLength(DRIVER_COUNT));
  });

  it("stands still until the second level, then turns its wheels", () => {
    expect(LEVELS.map((level) => wheelSpins(level) > 0)).toEqual([false, false, true, true, true, true]);
  });

  it("keeps its wheels still for someone who asked for less motion", () => {
    expect(wheelSpins(4, false)).toBe(0);
  });

  it("puffs more smoke as it heats up", () => {
    const puffs = LEVELS.map((level) => mountTrain(level).findAll("circle[r='8']").length);
    expect(puffs).toEqual([0, 1, 2, 4, 6, 0]);
  });

  it("whistles and leaves only in the finale", () => {
    const departs = (level: StageLevel) => mountTrain(level).findAll("animateTransform[values='0 0;240 0']").length;
    expect(departs(4)).toBe(0);
    expect(departs(5)).toBe(1);
    expect(mountTrain(5).findAll("circle[fill='#ffffff']")).toHaveLength(3);
  });
});
