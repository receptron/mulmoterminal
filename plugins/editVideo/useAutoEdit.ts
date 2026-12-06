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
  /** How many changes the user has made to the edit: a job's clips replace the edit only if none came while it ran. */
  editSteps: () => number;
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

/** The transcription model's download: started on the user's word, followed until it is ready, then `onReady`. An
 *  answer arriving after the card closed (`closed`) changes nothing. */
function modelDownload(later: Later, closed: () => boolean, onReady: () => Promise<void>) {
  const error = ref<string | null>(null);
  const downloading = ref(false);

  async function awaitModel() {
    const answer = await modelStatus();
    if (closed()) return;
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
    if (closed()) return;
    if (typeof answer === "string") {
      error.value = answer;
      return;
    }
    downloading.value = true;
    await awaitModel();
  }

  return { modelError: error, downloading, download };
}

/** A line's text fixed through the server, which answers the transcript as it now lists; kept with the card.
 *  `fixesMade` counts the ones that landed. */
function transcriptFixes(transcript: Ref<KeptTranscript | null>, options: AutoEditOptions, closed: () => boolean) {
  const fixError = ref<string | null>(null);
  const fixesMade = ref(0);

  async function fixLine(line: TranscriptLine, text: string): Promise<boolean> {
    const kept = transcript.value;
    const videoPath = options.videoPath();
    if (kept === null || videoPath === null) return false;
    const answer = await fixTranscriptLine({ videoPath, transcriptPath: kept.transcriptPath, start: line.start, end: line.end, was: line.text, text });
    if (closed()) return false;
    fixError.value = answer.ok ? null : answer.error;
    if (!answer.ok) return false;
    fixesMade.value += 1;
    transcript.value = { transcriptPath: answer.transcriptPath, transcript: answer.transcript };
    options.keepTranscript(transcript.value);
    return true;
  }

  return { fixError, fixLine, fixesMade };
}

export function useAutoEdit(options: AutoEditOptions): AutoEdit {
  const status = ref<AutoEditStatus | null>(null);
  const transcript = ref<KeptTranscript | null>(options.initial);
  const timer = ref<ReturnType<typeof setTimeout> | null>(null);
  const lastMode = ref<AutoEditMode>("full");
  // An answer can arrive after the card closed; it must change nothing then, nor set another timer.
  const closed = ref(false);
  // Each start or resume is a new generation; an answer to an older request is dropped.
  const generation = ref(0);
  // The user's changes to the edit, and the corrections made, when the job being followed was started or found.
  const atStart = ref<{ steps: number; fixes: number } | null>(null);

  const later: Later = (next) => {
    if (!closed.value) timer.value = setTimeout(() => void next(), POLL_INTERVAL_MS);
  };
  const isClosed = () => closed.value;
  const model = modelDownload(later, isClosed, async () => start(lastMode.value));
  const { fixesMade, ...fixes } = transcriptFixes(transcript, options, isClosed);

  /** Where the job began: what it brings replaces only what has not changed since. */
  function markStart() {
    atStart.value = { steps: options.editSteps(), fixes: fixesMade.value };
  }

  function settle(result: AutoEditResult) {
    // A fix that landed since makes both the job's clips and its transcript older than what the card has.
    if (atStart.value?.fixes !== fixesMade.value) return;
    if (atStart.value.steps === options.editSteps()) options.applyClips(result);
    if (result.transcriptPath !== undefined && result.transcript !== undefined) {
      transcript.value = { transcriptPath: result.transcriptPath, transcript: result.transcript };
      options.keepTranscript(transcript.value);
    }
  }

  /** Shows a status of generation `asked`; follows a pending job until it ends, and settles what it brought. */
  async function show(next: AutoEditStatus, applyDone: boolean, asked: number) {
    if (closed.value || asked !== generation.value) return;
    status.value = next;
    if (next.state === "done" && applyDone) settle(next.result);
    const videoPath = options.videoPath();
    if (!isPending(next) || videoPath === null) return;
    later(async () => show(await autoEditStatus(videoPath), true, asked));
  }

  async function start(mode: AutoEditMode) {
    const videoPath = options.videoPath();
    if (closed.value || videoPath === null || (status.value !== null && isPending(status.value))) return;
    lastMode.value = mode;
    generation.value += 1;
    const asked = generation.value;
    markStart();
    await show(await startAutoEdit(videoPath, mode), true, asked);
  }

  async function resume(startIfNone: boolean) {
    const videoPath = options.videoPath();
    if (videoPath === null) return;
    generation.value += 1;
    const asked = generation.value;
    const found = await autoEditStatus(videoPath);
    if (asked !== generation.value) return;
    if (found.state === "none" && startIfNone) return start("full");
    // A job still running is followed from the edit as it is now; one that finished while the card was closed
    // brought clips the user may since have changed: shown, not applied.
    markStart();
    if (found.state !== "none") await show(found, isPending(found), asked);
  }

  onBeforeUnmount(() => {
    closed.value = true;
    if (timer.value !== null) clearTimeout(timer.value);
  });

  return { status, transcript, start, resume, ...model, ...fixes };
}
