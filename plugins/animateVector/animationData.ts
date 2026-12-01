import { isRecord } from "../../common/isRecord.js";
import { isAnimation, type Animation } from "./animation.js";

/** What the card is given: the animation, flat, and the agent's note. */
export type AnimationData = Animation & { note?: string };

export function isAnimationData(value: unknown): value is AnimationData {
  if (!isRecord(value)) return false;
  const { note, ...animation } = value;
  return (note === undefined || typeof note === "string") && isAnimation(animation);
}
