// The `quiet` frame: whether a session has reported nothing for a while (#4387). It says so whatever
// the session is doing; the browser shows it only on one that reads as running.
import { isRecord } from "./isRecord.js";

export const QUIET_AFTER_MINUTES = 10;

export interface QuietFrame {
  type: "quiet";
  quiet: boolean;
}

export const quietFrameOf = (msg: unknown): { quiet: boolean } | null =>
  isRecord(msg) && msg.type === "quiet" && typeof msg.quiet === "boolean" ? { quiet: msg.quiet } : null;
