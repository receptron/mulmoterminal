import type { ToolDefinition } from "gui-chat-protocol";
import { DEFAULT_POSITION, DEFAULT_SPEED, MAX_CLIPS, MAX_SPEED, MAX_TEXT_LENGTH, MAX_TEXTS, MAX_TIME_S, MIN_SPEED, TEXT_POSITIONS } from "./edit.js";

export const EDIT_VIDEO_TOOL_NAME = "editVideo";

const SECONDS = { type: "number", minimum: 0, maximum: MAX_TIME_S };

export const TOOL_DEFINITION: ToolDefinition = {
  type: "function",
  name: EDIT_VIDEO_TOOL_NAME,
  description:
    "Show a plan for editing a video on the Canvas: the parts kept, in order, and text shown over them. Its player plays the edit, skipping what is cut, " +
    "so the user can check it before you render it. It writes no file. Each call carries the WHOLE edit (absolute, not changes from the last call).",
  prompt:
    `Before rendering a cut, a join, a speed change or text on a video with ffmpeg, call ${EDIT_VIDEO_TOOL_NAME} to show the plan, and render it once the user agrees. ` +
    "The user can change the clips and the text on the card; when they send back an edit, render exactly that, text included. " +
    "For a talk, autoCut: true cuts the silences (and, with transcriptPath, the filler words) for you.",
  parameters: {
    type: "object",
    properties: {
      videoPath: { type: "string", description: "Absolute path of the source video (MP4, WebM, MOV); a call with the same path replaces its card." },
      clips: {
        type: "array",
        maxItems: MAX_CLIPS,
        description:
          "The parts kept, in play order; they may overlap. start and end are seconds in the source. " +
          `speed ${MIN_SPEED}..${MAX_SPEED} (default ${DEFAULT_SPEED}). Leave clips out to start from the whole video as one clip; the card reads its length.`,
        items: {
          type: "object",
          properties: { start: SECONDS, end: SECONDS, speed: { type: "number", minimum: MIN_SPEED, maximum: MAX_SPEED } },
          required: ["start", "end"],
        },
      },
      texts: {
        type: "array",
        maxItems: MAX_TEXTS,
        description: "Subtitles and titles. start and end are seconds on the EDITED timeline (after cuts and speed changes), not in the source.",
        items: {
          type: "object",
          properties: {
            text: { type: "string", maxLength: MAX_TEXT_LENGTH },
            start: SECONDS,
            end: SECONDS,
            position: { type: "string", enum: [...TEXT_POSITIONS], description: `Default ${DEFAULT_POSITION}.` },
          },
          required: ["text", "start", "end"],
        },
      },
      note: { type: "string", description: "One line on what the edit is for, shown on the card." },
      transcriptPath: {
        type: "string",
        description: "Absolute path of the video's mulmorecast transcript (<name>.transcript.json); the card lists what is said beside the video.",
      },
      autoCut: {
        type: "boolean",
        description: "Let mulmorecast choose the clips: it cuts silence and, with transcriptPath, filler words. Replaces clips.",
      },
    },
    required: ["videoPath"],
  },
};
