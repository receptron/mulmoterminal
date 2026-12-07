import path from "node:path";
import { buildOutputPaths, readCaptionsToFix, saveCaptionsFix, TextFixError } from "mulmorecast";
import type { CaptionsFix, CaptionsToFixAnswer, FixRefusal } from "../../../plugins/editVideo/captionsFix.js";

// The card's fixes to a render's caption words, through mulmorecast's own reader and saver, so they land in the side
// file its `review` page and its next run read. Keyed by the source video, whose render the card knows.

export interface CaptionFixTools {
  read: (videoPath: string) => Promise<CaptionsToFixAnswer>;
  /** Saves the fix; rejects with `CaptionFixRefused` when mulmorecast will not take it. */
  save: (videoPath: string, fix: CaptionsFix) => Promise<void>;
}

export class CaptionFixRefused extends Error {
  readonly reason: FixRefusal;
  constructor(reason: FixRefusal, message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "CaptionFixRefused";
    this.reason = reason;
  }
}

const targetOf = (videoPath: string) => {
  const outputDir = path.dirname(videoPath);
  return { editedVideoPath: buildOutputPaths(videoPath, outputDir).video, outputDir };
};

async function read(videoPath: string): Promise<CaptionsToFixAnswer> {
  const captions = await readCaptionsToFix(targetOf(videoPath));
  if (captions === undefined) return { state: "none" };
  return {
    state: "ready",
    captions: {
      madeFrom: captions.madeFrom,
      cues: captions.cues.map(({ start_s, end_s, text }) => ({ start_s, end_s, text })),
      telops: captions.telops.map(({ start_s, text }) => ({ start_s, text })),
      topics: captions.topics.map(({ start_s, text }) => ({ start_s, text })),
    },
  };
}

async function save(videoPath: string, fix: CaptionsFix): Promise<void> {
  try {
    await saveCaptionsFix(targetOf(videoPath), fix);
  } catch (error) {
    if (error instanceof TextFixError) throw new CaptionFixRefused(error.reason, error.message, { cause: error });
    throw error;
  }
}

export const CAPTION_FIX_TOOLS: CaptionFixTools = { read, save };
