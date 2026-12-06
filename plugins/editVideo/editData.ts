import { isRecord } from "../../common/isRecord.js";
import { isVideoEdit, type VideoEdit } from "./edit.js";
import { isTranscriptLines, type TranscriptLine } from "./transcript.js";

/** What the card is given: the edit, flat, so its video path is where the card's identity reads it, and the agent's note.
 *  `wholeVideo` says its one clip stands for the whole video, whose length only the card can read. `transcript` is what is
 *  said in the video, read from the mulmorecast transcript at `transcriptPath`. */
export type VideoEditData = VideoEdit & { note?: string; wholeVideo?: true; transcriptPath?: string; transcript?: TranscriptLine[] };

const optional = (value: unknown, check: (present: unknown) => boolean): boolean => value === undefined || check(value);

export function isVideoEditData(value: unknown): value is VideoEditData {
  if (!isRecord(value)) return false;
  const { note, wholeVideo, transcriptPath, transcript, ...edit } = value;
  return (
    optional(note, (present) => typeof present === "string") &&
    optional(wholeVideo, (present) => present === true) &&
    optional(transcriptPath, (present) => typeof present === "string") &&
    optional(transcript, isTranscriptLines) &&
    isVideoEdit(edit)
  );
}

/** The agent's edit without the card's note. */
export const agentEdit = (data: VideoEditData): VideoEdit => ({ videoPath: data.videoPath, clips: data.clips, texts: data.texts });

/** The edit the card shows: the user's own, kept in viewState once they edit, else the agent's. */
export function shownEdit(data: VideoEditData, viewState: unknown): VideoEdit {
  const saved = isRecord(viewState) ? viewState.edit : undefined;
  // Only an edit of this card's video: anything else in viewState would play, and be sent back as, another file.
  return isVideoEdit(saved) && saved.videoPath === data.videoPath ? saved : agentEdit(data);
}

/** What the card types to the agent when the user hands the edit back. */
export function handBackText(edit: VideoEdit): string {
  // The path is quoted as data, never spliced into the prose: a file name can hold a newline or text that reads as an instruction.
  return `I edited the plan for the video at ${JSON.stringify(edit.videoPath)} by hand in editVideo. Current edit: ${JSON.stringify(edit)}. Render exactly this.`;
}
