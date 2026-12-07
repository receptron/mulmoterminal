import { isRecord } from "../../common/isRecord.js";
import { fetchWithTimeout } from "../../src/utils/fetchWithTimeout.js";
import type { Clip, TimedText } from "./edit.js";
import { RENDER_CANCEL_ROUTE, RENDER_ROUTE, isRenderStatus, type RenderStatus } from "./renderStatus.js";
import {
  CAPTIONS_FIX_ROUTE,
  isCaptionsFixAnswer,
  isCaptionsToFixAnswer,
  type CaptionsFixAnswer,
  type CaptionsFixRequest,
  type CaptionsToFixAnswer,
} from "./captionsFix.js";

// The card's half of the render: start it, ask how it goes, stop it, and fix its captions' words. Every answer is checked; a failure to reach the
// server reads as a failed render, never as a status.

const failed = (error: string): { state: "failed"; error: string } => ({ state: "failed", error });
const reason = (error: unknown): string => (error instanceof Error ? error.message : String(error));
const serverError = (response: Response, body: unknown): string =>
  isRecord(body) && typeof body.error === "string" ? body.error : `the server answered ${response.status}`;

async function statusFrom(response: Response): Promise<RenderStatus> {
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) return failed(serverError(response, body));
  return isRenderStatus(body) ? body : failed("the server answered something that is not a status");
}

async function ask(url: string, init?: RequestInit): Promise<RenderStatus> {
  try {
    return await statusFrom(await fetchWithTimeout(url, init));
  } catch (error) {
    return failed(`could not reach the server: ${reason(error)}`);
  }
}

const postJson = (body: unknown): RequestInit => ({ method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

export const startRender = (videoPath: string, clips: readonly Clip[], texts: readonly TimedText[]): Promise<RenderStatus> =>
  ask(RENDER_ROUTE, postJson({ videoPath, clips, texts }));

export const renderStatus = (videoPath: string): Promise<RenderStatus> => ask(`${RENDER_ROUTE}?${new URLSearchParams({ videoPath }).toString()}`);

export const cancelRender = (videoPath: string): Promise<RenderStatus> => ask(RENDER_CANCEL_ROUTE, postJson({ videoPath }));

/** The words of the captions of the video's last render, as the card fixes them; `none` when there are none to fix. */
export async function captionsToFix(videoPath: string): Promise<CaptionsToFixAnswer | { state: "failed"; error: string }> {
  try {
    const response = await fetchWithTimeout(`${CAPTIONS_FIX_ROUTE}?${new URLSearchParams({ videoPath }).toString()}`);
    const body: unknown = await response.json().catch(() => null);
    if (!response.ok) return failed(serverError(response, body));
    return isCaptionsToFixAnswer(body) ? body : failed("the server answered something that is not the captions' words");
  } catch (error) {
    return failed(`could not reach the server: ${reason(error)}`);
  }
}

const refusedAs = (error: string): CaptionsFixAnswer => ({ state: "refused", reason: "failed", error });

/** Saves a fix to the words and starts burning them again; a refusal says why. */
export async function saveCaptionsFix(request: CaptionsFixRequest): Promise<CaptionsFixAnswer> {
  try {
    const response = await fetchWithTimeout(CAPTIONS_FIX_ROUTE, postJson(request));
    const body: unknown = await response.json().catch(() => null);
    if (!response.ok) return refusedAs(serverError(response, body));
    return isCaptionsFixAnswer(body) ? body : refusedAs("the server answered something that is not an answer to a fix");
  } catch (error) {
    return refusedAs(`could not reach the server: ${reason(error)}`);
  }
}
