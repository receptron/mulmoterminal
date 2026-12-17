import type { InjectionKey, Ref } from "vue";
import type { HeatPalette } from "./heatPalette";
import type { StageLevel } from "./stageLevel";

/** What HeatStage hands every picture: the level to draw, the theme's colours, and whether it may move. */
export interface HeatFigureProps {
  level: StageLevel;
  palette: HeatPalette;
  animate: boolean;
}

/** A number fixed per session, for a picture that comes in variants. Injected rather than a prop so
 *  every picture keeps the three-prop contract above. */
export const HEAT_SEED: InjectionKey<Readonly<Ref<number>>> = Symbol("heat-seed");
