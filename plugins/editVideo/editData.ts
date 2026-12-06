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

/** What the Transcribe button types to the agent. The command is in editVideo's own instructions, which name this install's
 *  mulmorecast and the workspace's model; the path is quoted as data, as in `handBackText`. */
export const transcribeRequestText = (videoPath: string): string =>
  `Transcribe the video at ${JSON.stringify(videoPath)} with the mulmorecast command in editVideo's instructions ` +
  "(call editVideo for this video again to see them), then call editVideo again with transcriptPath set to the transcript it wrote.";

/** What the Auto-cut button types to the agent: the same video, cut by mulmorecast, with the transcript when there is one. */
export function autoCutRequestText(videoPath: string, transcriptPath: string | undefined): string {
  const withTranscript = transcriptPath === undefined ? "" : ` and transcriptPath ${JSON.stringify(transcriptPath)}`;
  return `Auto-cut the video at ${JSON.stringify(videoPath)}: call editVideo with autoCut: true${withTranscript}, keeping the note.`;
}
