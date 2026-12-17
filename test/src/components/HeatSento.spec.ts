import { describe, expect, it } from "vitest";
import { mount } from "@vue/test-utils";
import HeatStage from "../../../src/components/cpuHeat/HeatStage.vue";
import { HEAT_PALETTE } from "../../../src/components/cpuHeat/heatPalette";
import { SENTO_MURALS } from "../../../src/components/cpuHeat/sentoMural";
import type { StageLevel } from "../../../src/components/cpuHeat/stageLevel";

const LEVELS: StageLevel[] = [0, 1, 2, 3, 4, 5];
const mountSento = (level: StageLevel, { animate = true, seed = 0 } = {}) =>
  mount(HeatStage, { props: { pattern: "sento", level, seed, palette: HEAT_PALETTE.dark, animate } });
const muralOf = (seed: number) => mountSento(2, { seed }).find("[data-mural]").attributes("data-mural");

describe("sento heat picture", () => {
  it.each(LEVELS)("draws the mural and the tub at level %i, with and without motion", (level) => {
    [true, false].forEach((animate) => {
      const wrapper = mountSento(level, { animate });
      expect(wrapper.find("[data-mural]").exists()).toBe(true);
      expect(wrapper.findAll("rect").length).toBeGreaterThan(1);
    });
  });

  it("paints every mural, one per seed, and the same one for the same seed", () => {
    expect(SENTO_MURALS.map((_, seed) => muralOf(seed))).toEqual([...SENTO_MURALS]);
    expect(muralOf(7)).toBe(muralOf(7));
  });

  it("paints the first mural when no seed is given", () => {
    const wrapper = mount(HeatStage, { props: { pattern: "sento", level: 1, palette: HEAT_PALETTE.light, animate: false } });
    expect(wrapper.find("[data-mural]").attributes("data-mural")).toBe(SENTO_MURALS[0]);
  });

  it("bubbles only at the two hottest levels, more at the top", () => {
    const bubbles = LEVELS.map((level) => mountSento(level).findAll("circle[fill='none']").length);
    expect(bubbles).toEqual([0, 0, 0, 4, 9, 0]);
  });

  it("boils over only in the finale", () => {
    const splashOf = (level: StageLevel) => mountSento(level).findAll("animateMotion").length;
    expect(splashOf(4)).toBe(0);
    expect(splashOf(5)).toBeGreaterThan(0);
  });
});
