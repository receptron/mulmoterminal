// The sessions the server closed, and when (#4216). A page hears of a close once and keeps it in memory, so a cell
// that missed the notice, or was reloaded after it, is told here when it connects.
import { promises as fs } from "node:fs";
import path from "node:path";
import { MULMOTERMINAL_HOME } from "../config/env.js";
import { hasErrnoCode, messageOf } from "../errors.js";
import { closedLine, parseClosedLog, REOPENED } from "./closed-session-rules.js";
import { trackPersistQueue } from "./reaping/persist-drain.js";

const CLOSED_SESSIONS_FILE = path.join(MULMOTERMINAL_HOME, "closed-sessions.log");
const closedAtById = new Map<string, number>();

let isHydrated = false;
export const closedSessionsHydrated: Promise<void> = (async () => {
  try {
    const logged = parseClosedLog(await fs.readFile(CLOSED_SESSIONS_FILE, "utf8"));
    // What happened while the log was being read is newer than the log.
    logged.forEach((closedAt, id) => {
      const newer = closedAtById.get(id);
      if (newer === REOPENED && closedAt !== REOPENED) append(closedLine(id, REOPENED));
      closedAtById.set(id, newer ?? closedAt);
    });
  } catch (err) {
    if (!hasErrnoCode(err) || err.code !== "ENOENT") console.error(`[closed-sessions] could not read ${CLOSED_SESSIONS_FILE}: ${messageOf(err)}`);
  }
  isHydrated = true;
})();

let persist: Promise<void> = Promise.resolve();
trackPersistQueue(() => persist);
function append(line: string): void {
  persist = persist
    .then(() => fs.mkdir(MULMOTERMINAL_HOME, { recursive: true }))
    .then(() => fs.appendFile(CLOSED_SESSIONS_FILE, line))
    .catch((err) => console.error(`[closed-sessions] could not write ${CLOSED_SESSIONS_FILE}: ${messageOf(err)}`));
}

export const sessionClosedAt = (id: string): number | undefined => closedAtById.get(id);

/** The agent ended by itself and its cell goes. Not kept over a restart: a machine that shuts down can end every agent
 *  cleanly at once, and its cells must come back. */
export function rememberSessionEnded(id: string): void {
  closedAtById.set(id, Date.now());
}

/** Somebody asked for the session to end and its cell to go. */
export function rememberSessionClosed(id: string): void {
  const closedAt = Date.now();
  closedAtById.set(id, closedAt);
  append(closedLine(id, closedAt));
}

/** The session runs again, whichever way it was opened. */
export function forgetSessionClosed(id: string): void {
  const closedAt = closedAtById.get(id);
  if (closedAt === REOPENED || (closedAt === undefined && isHydrated)) return;
  closedAtById.set(id, REOPENED);
  // Before that, only the log can say whether there is a close to take back.
  if (isHydrated) append(closedLine(id, REOPENED));
}
