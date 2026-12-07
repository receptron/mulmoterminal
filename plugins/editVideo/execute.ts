import type { ToolResult } from "gui-chat-protocol";
import type { Transcript } from "mulmorecast";
import { isRecord } from "../../common/isRecord.js";
import { isAbsoluteOrHome, MAX_PATH_LENGTH } from "../retouchPhoto/imagePath.js";
import { asksForWholeVideo, readVideoEdit, type Clip, type VideoEdit } from "./edit.js";
import type { VideoEditData } from "./editData.js";
import { editLength, formatTime, startsAfterEnd } from "./timeline.js";
import { transcriptLines } from "./transcript.js";
import { checkVideoPath } from "./videoPath.js";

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
      "(out-of-range values were clamped; jsonData has what is shown). This call writes no file: render this edit with ffmpeg when the user agrees. " +
      "The card can also render the edit itself, as <name>.edited.mp4 beside the video with the card's text burned in, then burns mulmorecast's captions into <name>.edited.captioned.mp4 when the video has a transcript (any edit: parts sped up, moved or repeated are captioned where they play), and the user can fix their words there and burn again; a button then has Claude Code write the publish text (title ideas, a description with chapters, tags) as <name>.edited.youtube.md (mulmorecast's publish step, so a shorts list beside it gets its text too). " +
      "The user can trim, split, reorder and delete clips, and write, retime, place and delete the text, on the card and send the whole edit back; render exactly what they send. " +
      "To change it, call again with the whole edit.",
    data,
    jsonData: data,
  };
}

/** The parts of mulmorecast a call may use, injected so the rules here are tested without ffmpeg or a model. */
export interface RecastTools {
  readTranscript: (transcriptPath: string) => Promise<Transcript>;
  autoCut: (videoPath: string, transcript: Transcript | undefined) => Promise<AutoCut>;
  /** The shell command that writes the video's transcript beside it. */
  transcribeCommand: (videoPath: string) => string;
}

export interface AutoCut {
  clips: Clip[];
  sourceDuration_s: number;
  fillerCuts: number;
}

type EditVideoResult = ToolResult<VideoEditData, VideoEditData>;

/** How much of a failure's text reaches the message: a failed ffmpeg run carries its whole stderr, up to hundreds of MB. */
export const MAX_ERROR_TEXT_LENGTH = 2000;
const ERROR_HEAD_LENGTH = 500;
const ELISION = " [...] ";

/** A failure as the message says it: the head names what failed and ffmpeg ends with why, so the middle is what goes. */
export function errorText(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error);
  if (text.length <= MAX_ERROR_TEXT_LENGTH) return text;
  const tailLength = MAX_ERROR_TEXT_LENGTH - ERROR_HEAD_LENGTH - ELISION.length;
  return [text.slice(0, ERROR_HEAD_LENGTH), text.slice(-tailLength)].join(ELISION);
}

interface TranscriptRead {
  transcriptPath?: string;
  transcript?: Transcript;
  problems: string[];
}

async function readTranscriptAt(raw: unknown, tools: RecastTools): Promise<TranscriptRead> {
  if (raw === undefined) return { problems: [] };
  if (typeof raw !== "string" || raw.length > MAX_PATH_LENGTH || !isAbsoluteOrHome(raw.trim())) {
    return { problems: ["transcriptPath must be an absolute path (or start with ~/) to a mulmorecast transcript"] };
  }
  const transcriptPath = raw.trim();
  try {
    return { transcriptPath, transcript: await tools.readTranscript(transcriptPath), problems: [] };
  } catch (error) {
    return { problems: [`the transcript at ${transcriptPath} could not be read: ${errorText(error)}`] };
  }
}

async function autoCutFor(videoPath: string, transcript: Transcript | undefined, tools: RecastTools): Promise<{ cut?: AutoCut; problems: string[] }> {
  try {
    return { cut: await tools.autoCut(videoPath, transcript), problems: [] };
  } catch (error) {
    return { problems: [`the auto-cut failed, so the clips given are shown: ${errorText(error)}`] };
  }
}

function autoCutLine(cut: AutoCut): string {
  const fillers = cut.fillerCuts === 0 ? "" : `, ${plural(cut.fillerCuts, "filler word")} among the cuts`;
  return `Auto-cut by mulmorecast: ${plural(cut.clips.length, "part")} kept, ${formatTime(editLength(cut.clips))} of ${formatTime(cut.sourceDuration_s)}${fillers}.`;
}

function transcribeHint(videoPath: string, tools: RecastTools): string {
  return (
    ` To show what is said beside the video, and to cut filler words too in an auto-cut, transcribe it on this machine: run \`${tools.transcribeCommand(videoPath)}\` ` +
    "(add --language en for English; Japanese is the default), then call again with transcriptPath set to the <name>.transcript.json it writes. " +
    "If it says the model is missing, it prints the download command; ask the user before downloading."
  );
}

function withRecast(result: EditVideoResult, read: TranscriptRead, cut: AutoCut | undefined, problems: readonly string[], hint: string): EditVideoResult {
  const notes = [...(cut ? [autoCutLine(cut)] : []), ...(problems.length === 0 ? [] : [`Not used: ${problems.join("; ")}.`])];
  const message = [result.message, ...notes].filter((part) => part !== undefined && part !== "").join(" ");
  if (!result.data) return { ...result, message };
  const lines = read.transcript ? transcriptLines(read.transcript) : undefined;
  const data: VideoEditData = {
    ...result.data,
    ...(read.transcriptPath === undefined ? {} : { transcriptPath: read.transcriptPath }),
    ...(lines ? { transcript: lines } : {}),
  };
  return { ...result, message, data, jsonData: data, instructions: `${result.instructions ?? ""}${lines ? "" : hint}` };
}

/** The tool call: the transcript read and the auto-cut made first, then the card built from the call with their results. */
export async function executeEditVideo(args: unknown, tools: RecastTools): Promise<EditVideoResult> {
  const source = isRecord(args) ? args : {};
  const video = checkVideoPath(source.videoPath);
  if (!video.ok) return buildEditVideoResult(source);
  const read = await readTranscriptAt(source.transcriptPath, tools);
  const autoCut = source.autoCut === true ? await autoCutFor(video.videoPath, read.transcript, tools) : { problems: [] };
  const edit = autoCut.cut ? { ...source, clips: autoCut.cut.clips } : source;
  return withRecast(buildEditVideoResult(edit), read, autoCut.cut, [...read.problems, ...autoCut.problems], transcribeHint(video.videoPath, tools));
}
