import { isRecord } from "../../common/isRecord.js";
import { isVideoEdit, type VideoEdit } from "./edit.js";

/** What the card is given: the edit, flat, so its video path is where the card's identity reads it, and the agent's note. */
export type VideoEditData = VideoEdit & { note?: string };

export function isVideoEditData(value: unknown): value is VideoEditData {
  if (!isRecord(value)) return false;
  const { note, ...edit } = value;
  return (note === undefined || typeof note === "string") && isVideoEdit(edit);
}
