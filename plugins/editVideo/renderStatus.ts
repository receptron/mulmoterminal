import { isRecord } from "../../common/isRecord.js";
import type { Clip } from "./edit.js";
import { isClipList } from "./autoEditStatus.js";

// The render the card starts on the server: its status as the card polls it. The render itself is mulmorecast's.

/** Start a render (POST, `RenderStart`), or read its status (GET, `?videoPath=`). */
export const RENDER_ROUTE = "/api/plugin/editVideo/render";
/** Stop the render of a video (POST, `{ videoPath }`). */
export const RENDER_CANCEL_ROUTE = "/api/plugin/editVideo/render/cancel";

export interface RenderStart {
  videoPath: string;
  clips: Clip[];
}

export type RenderStatus =
  | { state: "idle" }
  | { state: "rendering"; clips: Clip[] }
  | { state: "done"; outputPath: string; clips: Clip[] }
  | { state: "failed"; error: string }
  | { state: "cancelled" }
  | { state: "unavailable"; missing: string[] };

const isStrings = (value: unknown): value is string[] => Array.isArray(value) && value.every((each) => typeof each === "string");

export function isRenderStatus(value: unknown): value is RenderStatus {
  if (!isRecord(value)) return false;
  switch (value.state) {
    case "idle":
    case "cancelled":
      return true;
    case "rendering":
      return isClipList(value.clips);
    case "done":
      return typeof value.outputPath === "string" && isClipList(value.clips);
    case "failed":
      return typeof value.error === "string";
    case "unavailable":
      return isStrings(value.missing);
    default:
      return false;
  }
}

export const isRendering = (status: RenderStatus | null): boolean => status?.state === "rendering";
