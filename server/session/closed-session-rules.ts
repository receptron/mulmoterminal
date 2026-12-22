// When a cell asks for a session the server has closed. Pure: the state and the disk are in closed-sessions.ts.
import { SESSION_ID_RE } from "../config/env.js";

/** Logged and kept in place of the time for a session that runs again. */
export const REOPENED = 0;

/** A cell that already held the session when it was closed was left behind by the close. One that began to hold it
 *  afterwards is somebody opening it again. */
export const closedWhileHeld = (closedAt: number | undefined, heldMs: number, now: number): boolean =>
  closedAt !== undefined && closedAt !== REOPENED && closedAt > now - heldMs;

/** The query's elapsed time, or null when it names none that can be used: then nothing is known and the session resumes. */
export function parseHeldMs(raw: string | null): number | null {
  if (raw === null || !/^\d+$/.test(raw)) return null;
  const heldMs = Number(raw);
  return Number.isSafeInteger(heldMs) ? heldMs : null;
}

export const closedLine = (id: string, closedAt: number): string => `\n${id} ${String(closedAt)}`;

/** When each session was closed, or REOPENED, from the log's lines. The last line about a session holds. */
export function parseClosedLog(contents: string): Map<string, number> {
  const closed = new Map<string, number>();
  contents.split("\n").forEach((line) => {
    const [id, at, ...others] = line.trim().split(" ");
    const closedAt = parseHeldMs(at ?? null);
    if (!id || !SESSION_ID_RE.test(id) || closedAt === null || others.length > 0) return;
    closed.set(id, closedAt);
  });
  return closed;
}
