import type { Transcript } from "mulmorecast";
import type { AutoCut } from "../../../plugins/editVideo/execute.js";
import type { AutoEditMode, AutoEditResult, AutoEditStart, AutoEditStatus, AutoEditStep } from "../../../plugins/editVideo/autoEditStatus.js";
import { isPending } from "../../../plugins/editVideo/autoEditStatus.js";
import { transcriptLines } from "../../../plugins/editVideo/transcript.js";

// The automatic edits a card starts, one per video, run one at a time: a transcription takes the whole machine's
// attention for minutes, and two at once only makes both slower. Everything that touches the disk or runs a command is
// a tool, so the order of the steps and what each failure leaves are decided here and tested without ffmpeg or a model.

export interface AutoEditTools {
  /** Commands the mode needs that this machine does not have. */
  missingCommands: (mode: AutoEditMode) => string[];
  /** Whether the transcription model is downloaded. */
  modelReady: () => boolean;
  /** The transcript mulmorecast wrote beside the video before, if there is one. */
  existingTranscript: (videoPath: string) => Promise<string | null>;
  /** Transcribes the video (filling what the transcriber skipped) and says where the transcript was written. */
  transcribe: (videoPath: string, language: string) => Promise<string>;
  readTranscript: (transcriptPath: string) => Promise<Transcript>;
  autoCut: (videoPath: string, transcript: Transcript | undefined) => Promise<AutoCut>;
}

export interface AutoEditJobs {
  start: (request: AutoEditStart) => Promise<AutoEditStatus>;
  status: (videoPath: string) => AutoEditStatus;
  /** Resolves once every job started so far has finished; for tests and shutdown. */
  idle: () => Promise<void>;
}

/** A failure as the card shows it: short, since a failed ffmpeg run carries its whole stderr. */
const MAX_ERROR_LENGTH = 1000;
export const briefError = (error: unknown): string => {
  const text = error instanceof Error ? error.message : String(error);
  return text.length > MAX_ERROR_LENGTH ? `${text.slice(0, MAX_ERROR_LENGTH)} [...]` : text;
};
const failure = (error: unknown): AutoEditStatus => ({ state: "failed", error: briefError(error) });

/** What a job cannot start without, said before it waits in line: commands first, then the model when it transcribes.
 *  A full job over a video already transcribed only cuts, so it needs only what cutting needs. */
async function blocker(tools: AutoEditTools, request: AutoEditStart): Promise<{ status: AutoEditStatus | null; transcriptPath: string | null }> {
  const transcriptPath = await tools.existingTranscript(request.videoPath);
  const transcribes = request.mode === "full" && transcriptPath === null;
  const missing = tools.missingCommands(transcribes ? "full" : "cut");
  if (missing.length > 0) return { status: { state: "unavailable", missing }, transcriptPath: null };
  return { status: transcribes && !tools.modelReady() ? { state: "needsModel" } : null, transcriptPath };
}

export function createAutoEditJobs(tools: AutoEditTools): AutoEditJobs {
  const statuses = new Map<string, AutoEditStatus>();
  let line: Promise<void> = Promise.resolve();

  const step = (videoPath: string, current: AutoEditStep) => statuses.set(videoPath, { state: "running", step: current });

  async function run(request: AutoEditStart, found: string | null): Promise<AutoEditResult> {
    const { videoPath, mode, language } = request;
    const transcribes = mode === "full" && found === null;
    if (transcribes) step(videoPath, "transcribing");
    const transcriptPath = transcribes ? await tools.transcribe(videoPath, language) : found;
    const transcript = transcriptPath === null ? undefined : await tools.readTranscript(transcriptPath);
    step(videoPath, "cutting");
    const cut = await tools.autoCut(videoPath, transcript);
    const lines = transcriptPath === null || transcript === undefined ? {} : { transcriptPath, transcript: transcriptLines(transcript) };
    return { clips: cut.clips, sourceDuration_s: cut.sourceDuration_s, fillerCuts: cut.fillerCuts, ...lines };
  }

  async function settle(request: AutoEditStart, found: string | null): Promise<void> {
    try {
      statuses.set(request.videoPath, { state: "done", result: await run(request, found) });
    } catch (error) {
      statuses.set(request.videoPath, failure(error));
    }
  }

  return {
    async start(request) {
      const pending = (): AutoEditStatus | null => {
        const current = statuses.get(request.videoPath);
        return current !== undefined && isPending(current) ? current : null;
      };
      const before = pending();
      if (before !== null) return before;
      const { status, transcriptPath } = await blocker(tools, request);
      // Another start for this video may have queued its job while this one looked for the transcript.
      const meanwhile = pending();
      if (meanwhile !== null) return meanwhile;
      if (status !== null) return status;
      statuses.set(request.videoPath, { state: "queued" });
      line = line.then(() => settle(request, transcriptPath));
      return { state: "queued" };
    },
    status: (videoPath) => statuses.get(videoPath) ?? { state: "none" },
    idle: () => line,
  };
}
