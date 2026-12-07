import { isRecord } from "../../common/isRecord.js";
import { fetchWithTimeout } from "../../src/utils/fetchWithTimeout.js";

// How the card asks the server about one of its jobs: every answer is checked, and a failure to reach the server or an
// answer that is not a status reads as a failed job, never as a status.

export type Failed = { state: "failed"; error: string };

export const failed = (error: string): Failed => ({ state: "failed", error });
export const reason = (error: unknown): string => (error instanceof Error ? error.message : String(error));
export const serverError = (response: Response, body: unknown): string =>
  isRecord(body) && typeof body.error === "string" ? body.error : `the server answered ${response.status}`;

export const postJson = (body: unknown): RequestInit => ({ method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

export const withVideoPath = (route: string, videoPath: string): string => `${route}?${new URLSearchParams({ videoPath }).toString()}`;

export async function askJob<S>(url: string, init: RequestInit | undefined, isStatus: (value: unknown) => value is S): Promise<S | Failed> {
  try {
    const response = await fetchWithTimeout(url, init);
    const body: unknown = await response.json().catch(() => null);
    if (!response.ok) return failed(serverError(response, body));
    return isStatus(body) ? body : failed("the server answered something that is not a status");
  } catch (error) {
    return failed(`could not reach the server: ${reason(error)}`);
  }
}
