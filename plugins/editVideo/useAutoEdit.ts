import { onBeforeUnmount, ref, type Ref } from "vue";
import { isRecord } from "../../common/isRecord.js";
import { isPending, type AutoEditMode, type AutoEditResult, type AutoEditStatus } from "./autoEditStatus.js";
import { autoEditStatus, downloadModel, fixTranscriptLine, modelStatus, startAutoEdit } from "./autoEditClient.js";
import { isTranscriptLines, type TranscriptLine } from "./transcript.js";

// The card's automatic edit: the job's status while it runs, the transcript the card lists (the agent's, or the one a
// job or a correction brought), and the model download a first transcription needs.

/** How often the card asks while a job runs or the model downloads: a transcription takes minutes, a step seconds. */
export const POLL_INTERVAL_MS = 2000;

/** The transcript a job or a correction brought, kept in viewState so the card shows it when it opens again. */
export interface KeptTranscript {
  transcriptPath: string;
  transcript: TranscriptLine[];
}

export function keptTranscript(viewState: unknown): KeptTranscript | null {
  const kept = isRecord(viewState) ? viewState.transcript : undefined;
  return isRecord(kept) && typeof kept.transcriptPath === "string" && isTranscriptLines(kept.transcript)
    ? { transcriptPath: kept.transcriptPath, transcript: kept.transcript }
    : null;
}

export interface AutoEditOptions {
  videoPath: () => string | null;
  /** The transcript the card opens with. */
  initial: KeptTranscript | null;
  /** A finished job's clips, for the card to put in its edit. */
  applyClips: (result: AutoEditResult) => void;
  /** A transcript to keep with the card. */
  keepTranscript: (kept: KeptTranscript) => void;
}

export interface AutoEdit {
  status: Ref<AutoEditStatus | null>;
  transcript: Ref<KeptTranscript | null>;
  /** The model download's failure, or null. */
  modelError: Ref<string | null>;
  downloading: Ref<boolean>;
  /** The last correction's failure, or null. */
  fixError: Ref<string | null>;
  start: (mode: AutoEditMode) => Promise<void>;
  /** Looks for a job already running or done for this video (the card was opened again), and starts one when asked. */
  resume: (startIfNone: boolean) => Promise<void>;
  download: () => Promise<void>;
  fixLine: (line: TranscriptLine, text: string) => Promise<boolean>;
}

type Later = (next: () => Promise<void>) => void;

/** The transcription model's download: started on the user's word, followed until it is ready, then `onReady`. */
function modelDownload(later: Later, onReady: () => Promise<void>) {
  const error = ref<string | null>(null);
  const downloading = ref(false);

  async function awaitModel() {
    const answer = await modelStatus();
    if (typeof answer === "string" || answer.model.state === "error") {
      downloading.value = false;
      error.value = typeof answer === "string" ? answer : (answer.model.error ?? "the download failed");
      return;
    }
    if (answer.model.state !== "ready") {
      later(awaitModel);
      return;
    }
    downloading.value = false;
    await onReady();
  }

  async function download() {
    error.value = null;
    const answer = await downloadModel();
    if (typeof answer === "string") {
      error.value = answer;
      return;
    }
    downloading.value = true;
    await awaitModel();
  }

  return { error, downloading, download };
}

export function useAutoEdit(options: AutoEditOptions): AutoEdit {
  const status = ref<AutoEditStatus | null>(null);
  const transcript = ref<KeptTranscript | null>(options.initial);
  const fixError = ref<string | null>(null);
  const timer = ref<ReturnType<typeof setTimeout> | null>(null);
  const lastMode = ref<AutoEditMode>("full");
  // An answer can arrive after the card closed; it must not set another timer then.
  const closed = ref(false);

  const later: Later = (next) => {
    if (!closed.value) timer.value = setTimeout(() => void next(), POLL_INTERVAL_MS);
  };
  const model = modelDownload(later, async () => start(lastMode.value));

  function settle(result: AutoEditResult) {
    options.applyClips(result);
    if (result.transcriptPath !== undefined && result.transcript !== undefined) {
      transcript.value = { transcriptPath: result.transcriptPath, transcript: result.transcript };
      options.keepTranscript(transcript.value);
    }
  }

  /** Shows a status; follows a pending job until it ends, and applies what it brought when it does. */
  async function show(next: AutoEditStatus, applyDone: boolean) {
    status.value = next;
    if (next.state === "done" && applyDone) settle(next.result);
    const videoPath = options.videoPath();
    if (!isPending(next) || videoPath === null) return;
    later(async () => show(await autoEditStatus(videoPath), true));
  }

  async function start(mode: AutoEditMode) {
    const videoPath = options.videoPath();
    if (videoPath === null || (status.value !== null && isPending(status.value))) return;
    lastMode.value = mode;
    await show(await startAutoEdit(videoPath, mode), true);
  }

  async function resume(startIfNone: boolean) {
    const videoPath = options.videoPath();
    if (videoPath === null) return;
    const found = await autoEditStatus(videoPath);
    if (found.state === "none" && startIfNone) await start("full");
    // A job finished while the card was closed brought clips the user may since have changed: shown, not applied.
    else if (found.state !== "none") await show(found, false);
  }

  async function fixLine(line: TranscriptLine, text: string): Promise<boolean> {
    const kept = transcript.value;
    if (kept === null) return false;
    const answer = await fixTranscriptLine({ transcriptPath: kept.transcriptPath, start: line.start, end: line.end, was: line.text, text });
    fixError.value = answer.ok ? null : answer.error;
    if (!answer.ok) return false;
    transcript.value = { transcriptPath: answer.transcriptPath, transcript: answer.transcript };
    options.keepTranscript(transcript.value);
    return true;
  }

  onBeforeUnmount(() => {
    closed.value = true;
    if (timer.value !== null) clearTimeout(timer.value);
  });

  return { status, transcript, modelError: model.error, downloading: model.downloading, fixError, start, resume, download: model.download, fixLine };
}
