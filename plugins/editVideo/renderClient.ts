import { isRecord } from "../../common/isRecord.js";
import { fetchWithTimeout } from "../../src/utils/fetchWithTimeout.js";
import type { Clip, TimedText } from "./edit.js";
import { RENDER_CANCEL_ROUTE, RENDER_ROUTE, isRenderStatus, type RenderStatus } from "./renderStatus.js";

// The card's half of the render: start it, ask how it goes, stop it. Every answer is checked; a failure to reach the
// server reads as a failed render, never as a status.

const failed = (error: string): RenderStatus => ({ state: "failed", error });
const reason = (error: unknown): string => (error instanceof Error ? error.message : String(error));

async function statusFrom(response: Response): Promise<RenderStatus> {
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) return failed(isRecord(body) && typeof body.error === "string" ? body.error : `the server answered ${response.status}`);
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
