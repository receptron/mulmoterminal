import type { ToolResult } from "gui-chat-protocol";
import { isRecord } from "../../common/isRecord.js";
import { formatNumber } from "../drawVector/svg.js";
import { readAnimation, type Animation } from "./animation.js";
import type { AnimationData } from "./animationData.js";

function describe(animation: Animation, problems: readonly string[]): string {
  const title = animation.title === undefined ? "" : ` ${JSON.stringify(animation.title)}`;
  const listed = animation.tracks.map((track) => `${track.name} (${track.keyframes.length} keyframes)`).join(", ");
  const tracks = animation.tracks.length === 0 ? "nothing animated" : `animated: ${listed}`;
  const looping = animation.loop ? ", looping" : "";
  const shown = `Showing the animation${title}, ${formatNumber(animation.duration)} s${looping}, view box ${animation.width} x ${animation.height}, ${tracks}.`;
  return problems.length === 0 ? shown : `${shown} Not used: ${problems.join("; ")}.`;
}

/** Every call draws a card: anything unusable is clamped, filled in or dropped, and the message says what was dropped. */
export function buildAnimateResult(args: unknown): ToolResult<AnimationData, AnimationData> {
  const source = isRecord(args) ? args : {};
  const { animation, problems } = readAnimation(source);
  const note = typeof source.note === "string" && source.note.trim() !== "" ? source.note.trim() : undefined;
  const data: AnimationData = { ...animation, ...(note === undefined ? {} : { note }) };
  return {
    title: animation.title ?? "Animation",
    message: describe(animation, problems),
    instructions:
      "The animation is on the user's Canvas, playing (out-of-range values were clamped, missing ones filled in; jsonData has what is shown). " +
      "To change it, call again with the whole document.",
    data,
    jsonData: data,
  };
}
