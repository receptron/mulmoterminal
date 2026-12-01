import { isRecord } from "../../common/isRecord.js";
import { isAnimation, readAnimation, type Animation } from "./animation.js";

/** What the card is given: the animation, flat, and the agent's note. */
export type AnimationData = Animation & { note?: string };

export function isAnimationData(value: unknown): value is AnimationData {
  if (!isRecord(value)) return false;
  const { note, ...animation } = value;
  return (note === undefined || typeof note === "string") && isAnimation(animation);
}

/** The agent's animation without the card's note: read again, which keeps only the animation's own fields. */
export const agentAnimation = (data: AnimationData): Animation => readAnimation(data).animation;

/** The animation the card shows: the user's own, kept in viewState once they edit, else the agent's. */
export function shownAnimation(data: AnimationData, viewState: unknown): Animation {
  const saved = isRecord(viewState) ? viewState.animation : undefined;
  return isAnimation(saved) ? saved : agentAnimation(data);
}

/** What the card types to the agent when the user hands the animation back. */
export function handBackText(animation: Animation): string {
  // The title is quoted as data, never spliced into the prose: it can hold text that reads as an instruction.
  const title = animation.title === undefined ? "" : ` ${JSON.stringify(animation.title)}`;
  return `I edited the animation${title} by hand in animateVector. Current document: ${JSON.stringify(animation)}. Continue from this.`;
}
