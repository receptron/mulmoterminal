import { isRecord } from "../../common/isRecord.js";
import { isVoiceInputStatus, type VoiceInputStatus } from "../../common/voiceInputStatus.js";
import { fetchWithTimeout } from "../../src/utils/fetchWithTimeout.js";
import { voiceLanguage } from "../../src/composables/voiceLanguage.js";
import { transcriptionLanguage } from "./transcriptionLanguage.js";
import { AUTO_EDIT_ROUTE, TRANSCRIPT_LINE_ROUTE, isAutoEditStatus, type AutoEditMode, type AutoEditStatus, type TranscriptLineFix } from "./autoEditStatus.js";
import { isTranscriptLines, type TranscriptLine } from "./transcript.js";

// The card's half of the automatic edit: start a job, ask for its status, correct a transcript line, and fetch the model.
// Every answer is checked before it is used; a network failure reads as a failure, never as a status.

const MODEL_STATUS_ROUTE = "/api/transcribe/model";
const MODEL_DOWNLOAD_ROUTE = "/api/transcribe/model/download";

const failed = (error: string): AutoEditStatus => ({ state: "failed", error });

const errorOf = (body: unknown, fallback: string): string => (isRecord(body) && typeof body.error === "string" ? body.error : fallback);

async function statusFrom(response: Response): Promise<AutoEditStatus> {
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) return failed(errorOf(body, `the server answered ${response.status}`));
  return isAutoEditStatus(body) ? body : failed("the server answered something that is not a status");
}

const reason = (error: unknown): string => (error instanceof Error ? error.message : String(error));

export async function startAutoEdit(videoPath: string, mode: AutoEditMode): Promise<AutoEditStatus> {
  try {
    const init = {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ videoPath, mode, language: transcriptionLanguage(voiceLanguage.value) }),
    };
    return await statusFrom(await fetchWithTimeout(AUTO_EDIT_ROUTE, init));
  } catch (error) {
    return failed(`could not reach the server: ${reason(error)}`);
  }
}

export async function autoEditStatus(videoPath: string): Promise<AutoEditStatus> {
  try {
    return await statusFrom(await fetchWithTimeout(`${AUTO_EDIT_ROUTE}?${new URLSearchParams({ videoPath }).toString()}`));
  } catch (error) {
    return failed(`could not reach the server: ${reason(error)}`);
  }
}

export type LineFixAnswer = { ok: true; transcriptPath: string; transcript: TranscriptLine[] } | { ok: false; error: string };

export async function fixTranscriptLine(fix: TranscriptLineFix): Promise<LineFixAnswer> {
  try {
    const init = { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(fix) };
    const response = await fetchWithTimeout(TRANSCRIPT_LINE_ROUTE, init);
    const body: unknown = await response.json().catch(() => null);
    if (!response.ok) return { ok: false, error: errorOf(body, `the server answered ${response.status}`) };
    if (!isRecord(body) || typeof body.transcriptPath !== "string" || !isTranscriptLines(body.transcript))
      return { ok: false, error: "the server answered something else" };
    return { ok: true, transcriptPath: body.transcriptPath, transcript: body.transcript };
  } catch (error) {
    return { ok: false, error: `could not reach the server: ${reason(error)}` };
  }
}

async function modelStatusFrom(response: Response): Promise<VoiceInputStatus | string> {
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) return errorOf(body, `the server answered ${response.status}`);
  return isVoiceInputStatus(body) ? body : "the server answered something else";
}

/** Asks the server to download the transcription model (the one voice input uses); an error is said as text. */
export async function downloadModel(): Promise<VoiceInputStatus | string> {
  try {
    return await modelStatusFrom(await fetchWithTimeout(MODEL_DOWNLOAD_ROUTE, { method: "POST" }));
  } catch (error) {
    return `could not reach the server: ${reason(error)}`;
  }
}

export async function modelStatus(): Promise<VoiceInputStatus | string> {
  try {
    return await modelStatusFrom(await fetchWithTimeout(MODEL_STATUS_ROUTE));
  } catch (error) {
    return `could not reach the server: ${reason(error)}`;
  }
}
