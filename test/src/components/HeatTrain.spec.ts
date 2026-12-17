import { describe, expect, it } from "vitest";
import { mount } from "@vue/test-utils";
import HeatStage from "../../../src/components/cpuHeat/HeatStage.vue";
import { HEAT_PALETTE, type HeatPalette } from "../../../src/components/cpuHeat/heatPalette";
import type { StageLevel } from "../../../src/components/cpuHeat/stageLevel";

const LEVELS: StageLevel[] = [0, 1, 2, 3, 4, 5];
const TURNING: StageLevel[] = [2, 3, 4];
const PUFFING: StageLevel[] = [1, 2, 3, 4];
const DRIVER_COUNT = 3;
const mountTrain = (level: StageLevel, animate = true, palette: HeatPalette = HEAT_PALETTE.dark) =>
  mount(HeatStage, { props: { pattern: "train", level, palette, animate } });
const secondsOf = (value: string | undefined): number => Number.parseFloat(value ?? "");
const strictlyFaster = (durations: number[]): boolean => durations.slice(1).every((seconds, index) => seconds < (durations[index] ?? 0));
const firstWheelTurn = (level: StageLevel) => secondsOf(mountTrain(level).find("animateTransform[type='rotate']").attributes("dur"));
const firstPuffFade = (level: StageLevel) => secondsOf(mountTrain(level).find("circle[r='8'] animate[attributeName='opacity']").attributes("dur"));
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

  it("turns its wheels faster at each level from the second", () => {
    expect(strictlyFaster(TURNING.map(firstWheelTurn))).toBe(true);
  });

  it("puffs faster at each level, and every puff fades in and out", () => {
    expect(strictlyFaster(PUFFING.map(firstPuffFade))).toBe(true);
    const puffs = mountTrain(4).findAll("circle[r='8']");
    expect(puffs.every((puff) => puff.find("animate[attributeName='opacity']").exists())).toBe(true);
  });

  it("fades out as it leaves, so a wide terminal does not keep it in view", () => {
    expect(mountTrain(5).findAll("animate[attributeName='opacity'][values='1;1;0']")).toHaveLength(1);
    expect(mountTrain(4).findAll("animate[attributeName='opacity'][values='1;1;0']")).toHaveLength(0);
  });

  it.each(["dark", "light"] as const)("whistles in the %s theme's steam colour, so the blend keeps it visible", (appearance) => {
    const palette = HEAT_PALETTE[appearance];
    const blasts = mountTrain(5, true, palette).findAll(`circle[fill='${palette.smoke}'] animate[attributeName='cy']`);
    expect(blasts).toHaveLength(3);
  });

  it("whistles and leaves only in the finale", () => {
    const departs = (level: StageLevel) => mountTrain(level).findAll("animateTransform[values='0 0;240 0']").length;
    expect(departs(4)).toBe(0);
    expect(departs(5)).toBe(1);
  });
});
