import { describe, expect, it } from "vitest";
import { mount, type VueWrapper } from "@vue/test-utils";
import HeatStage from "../../../src/components/cpuHeat/HeatStage.vue";
import { HEAT_PALETTE } from "../../../src/components/cpuHeat/heatPalette";
import { SENTO_MURALS, type SentoMural } from "../../../src/components/cpuHeat/sentoMural";
import type { StageLevel } from "../../../src/components/cpuHeat/stageLevel";

const LEVELS: StageLevel[] = [0, 1, 2, 3, 4, 5];
const HEATING: StageLevel[] = [0, 1, 2, 3, 4];
const ANIMATION = "animate, animateTransform, animateMotion";
const mountSento = (level: StageLevel, { animate = true, seed = 0 } = {}) =>
  mount(HeatStage, { props: { pattern: "sento", level, seed, palette: HEAT_PALETTE.dark, animate } });
const muralOf = (seed: number) => mountSento(2, { seed }).get("[data-mural]").attributes("data-mural");
const outsideMural = (wrapper: VueWrapper, selector: string) => wrapper.findAll(selector).filter((node) => node.element.closest("[data-mural]") === null);
const steamOf = (wrapper: VueWrapper) => outsideMural(wrapper, "path[stroke-linecap='round']");
const secondsOf = (value: string | undefined): number => Number.parseFloat(value ?? "");

// One thing each scene draws that no other does, so a lost branch shows up as a missing feature.
const MURAL_FEATURE: Record<SentoMural, { selector: string; count: number }> = {
  greatWave: { selector: "circle[r='4']", count: 5 },
  redFuji: { selector: "ellipse", count: 18 },
  thunderFuji: { selector: "polyline", count: 1 },
  barrelFuji: { selector: "ellipse[rx='62']", count: 1 },
  eveningShower: { selector: "line", count: 31 },
};

describe("sento heat picture", () => {
  it.each(LEVELS)("draws the tub and its water at level %i, with and without motion", (level) => {
    [true, false].forEach((animate) => expect(outsideMural(mountSento(level, { animate }), "rect")).toHaveLength(2));
  });

  it("paints every mural, one per seed, and the same one for the same seed", () => {
    expect(SENTO_MURALS.map((_, seed) => muralOf(seed))).toEqual([...SENTO_MURALS]);
    expect(muralOf(7)).toBe(muralOf(7));
  });

  it.each(SENTO_MURALS.map((mural, seed) => [mural, seed] as const))("paints the %s scene itself", (mural, seed) => {
    const { selector, count } = MURAL_FEATURE[mural];
    expect(mountSento(2, { seed }).get("[data-mural]").findAll(selector)).toHaveLength(count);
  });

  it("paints the first mural when no seed is given", () => {
    const wrapper = mount(HeatStage, { props: { pattern: "sento", level: 1, palette: HEAT_PALETTE.light, animate: false } });
    expect(wrapper.get("[data-mural]").attributes("data-mural")).toBe(SENTO_MURALS[0]);
  });

  it("steams more, and faster, as it heats up", () => {
    expect(LEVELS.map((level) => steamOf(mountSento(level)).length)).toEqual([0, 1, 3, 5, 8, 0]);
    const durations = [1, 2, 3, 4].map((level) =>
      secondsOf(
        steamOf(mountSento(level as StageLevel))[0]
          ?.find("animate")
          .attributes("dur"),
      ),
    );
    expect(durations.slice(1).every((seconds, index) => seconds < (durations[index] ?? 0))).toBe(true);
  });

  it("ripples from the first level and bubbles rise only at the two hottest", () => {
    const ripples = LEVELS.map((level) => outsideMural(mountSento(level), "animate[attributeName='d']").length);
    expect(ripples).toEqual([0, 1, 1, 1, 1, 0]);
    const rising = LEVELS.map((level) => mountSento(level).findAll("circle[fill='none'] animate[attributeName='cy']").length);
    expect(rising).toEqual([0, 0, 0, 4, 9, 0]);
  });

  it.each(HEATING)("stands still at level %i for someone who asked for less motion", (level) => {
    expect(mountSento(level, { animate: false }).findAll(ANIMATION)).toHaveLength(0);
  });

  it("boils over only in the finale: a splash and a cloud of steam", () => {
    HEATING.forEach((level) => expect(mountSento(level).findAll("animateMotion")).toHaveLength(0));
    const finale = mountSento(5);
    expect(finale.findAll("animateMotion")).toHaveLength(8);
    expect(finale.findAll("animate[attributeName='r']")).toHaveLength(4);
  });
});
