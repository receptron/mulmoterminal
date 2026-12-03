import type { ToolResult } from "gui-chat-protocol";
import { isRecord } from "../../common/isRecord.js";
import { asksForWholeVideo, readVideoEdit, type VideoEdit } from "./edit.js";
import type { VideoEditData } from "./editData.js";
import { editLength, formatTime, startsAfterEnd } from "./timeline.js";

const plural = (count: number, noun: string): string => `${count} ${noun}${count === 1 ? "" : "s"}`;

/** Text that starts after the last clip ends is never seen; said so the agent can retime it. */
function lateTexts(edit: VideoEdit): string[] {
  const length = editLength(edit.clips);
  return edit.texts.flatMap((text, index) =>
    startsAfterEnd(text, length) ? [`text ${index + 1} starts at or after the edit ends at ${formatTime(length)}`] : [],
  );
}

function describe(edit: VideoEdit, problems: readonly string[], wholeVideo: boolean): string {
  const clips = wholeVideo
    ? "the whole video as one clip (the card reads its length)"
    : `${plural(edit.clips.length, "clip")}, ${formatTime(editLength(edit.clips))} in all`;
  const shown = `Showing the edit of ${edit.videoPath}: ${clips}, ${plural(edit.texts.length, "timed text")}.`;
  const unseen = lateTexts(edit);
  return [
    shown,
    ...(problems.length === 0 ? [] : [`Not used: ${problems.join("; ")}.`]),
    ...(unseen.length === 0 ? [] : [`Not seen: ${unseen.join("; ")}.`]),
  ].join(" ");
}

/** A path that is not a video, or no clip to play, is narrate-only (no `data`), so no empty card is drawn. */
export function buildEditVideoResult(args: unknown): ToolResult<VideoEditData, VideoEditData> {
  const source = isRecord(args) ? args : {};
  const read = readVideoEdit(source);
  if (!read.ok) return { message: read.message };
  const note = typeof source.note === "string" && source.note.trim() !== "" ? source.note.trim() : undefined;
  const wholeVideo = asksForWholeVideo(source);
  const data: VideoEditData = { ...read.edit, ...(note === undefined ? {} : { note }), ...(wholeVideo ? { wholeVideo: true } : {}) };
  return {
    title: "Video edit",
    message: describe(read.edit, read.problems, wholeVideo),
    instructions:
      "The edit is on the user's Canvas: its player plays the kept clips in order, at their speeds, with the text over them " +
      "(out-of-range values were clamped; jsonData has what is shown). The card writes no file: render this edit with ffmpeg when the user agrees. " +
      "The user can trim, split, reorder and delete clips, and write, retime, place and delete the text, on the card and send the whole edit back; render exactly what they send. " +
      "To change it, call again with the whole edit.",
    data,
    jsonData: data,
  };
}
