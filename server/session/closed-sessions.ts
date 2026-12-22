// The sessions the server closed (#4216). A page hears of a close once and keeps it in memory, so a cell that missed the
// notice, or was reloaded after it, is told here when it connects.
import { promises as fs } from "node:fs";
import path from "node:path";
import { MULMOTERMINAL_HOME } from "../config/env.js";
import { hasErrnoCode, messageOf } from "../errors.js";
import { closedLine, openedLine, parseClosedLog } from "./closed-session-rules.js";
import { trackPersistQueue } from "./reaping/persist-drain.js";

const CLOSED_SESSIONS_FILE = path.join(MULMOTERMINAL_HOME, "closed-sessions.log");

/** `closed` is in the log. `ended` is known here only. `opened` came while the log was still being read, and outranks
 *  what it says. */
const known = new Map<string, "closed" | "ended" | "opened">();

// The closes are numbered as they come: a later one has a higher number, whatever the clock says.
let lastClose = 0;
const closeOf = new Map<string, number>();
/** By the name the page gave the opening: the last close there was when it was first heard of. */
const openings = new Map<string, number>();

let isHydrated = false;
/** Whether `known` has every close in the log. Without that, a session that runs again takes back one it may have there. */
let isLogKnown = false;
export const closedSessionsHydrated: Promise<void> = (async () => {
  try {
    const logged = parseClosedLog(await fs.readFile(CLOSED_SESSIONS_FILE, "utf8"));
    logged.forEach((id) => known.get(id) !== "opened" && known.set(id, "closed"));
    isLogKnown = true;
  } catch (err) {
    isLogKnown = hasErrnoCode(err) && err.code === "ENOENT";
    if (!isLogKnown) console.error(`[closed-sessions] could not read ${CLOSED_SESSIONS_FILE}: ${messageOf(err)}`);
  }
  isHydrated = true;
})();

let persist: Promise<void> = Promise.resolve();
trackPersistQueue(() => persist);
function append(line: string): void {
  persist = persist
    .then(() => fs.mkdir(MULMOTERMINAL_HOME, { recursive: true }))
    .then(() => fs.appendFile(CLOSED_SESSIONS_FILE, line))
    .catch((err) => {
      isLogKnown = false;
      console.error(`[closed-sessions] could not write ${CLOSED_SESSIONS_FILE}: ${messageOf(err)}`);
    });
}

export const isSessionClosed = (id: string): boolean => known.has(id) && known.get(id) !== "opened";

/** The number of the last close there was. */
export const closesSoFar = (): number => lastClose;
/** The number of this session's last close, 0 for none since the server started. */
export const lastCloseOf = (id: string): number => closeOf.get(id) ?? 0;
function countClose(id: string): void {
  lastClose += 1;
  closeOf.set(id, lastClose);
}

/** Whether the session was closed after the user opened it, which a retry of that opening must not undo. */
export function closedSinceOpening(id: string, opening: string): boolean {
  const before = openings.get(opening) ?? lastClose;
  openings.set(opening, before);
  return lastCloseOf(id) > before;
}

/** The agent ended by itself and its cell goes. Not kept over a restart: a machine that shuts down can end every agent
 *  cleanly at once, and its cells must come back. */
export function rememberSessionEnded(id: string): void {
  countClose(id);
  if (known.get(id) !== "closed") known.set(id, "ended");
}

/** Somebody asked for the session to end and its cell to go. */
export function rememberSessionClosed(id: string): void {
  countClose(id);
  known.set(id, "closed");
  append(closedLine(id));
}

/** The session runs again, whichever way it was opened. */
export function forgetSessionClosed(id: string): void {
  const mayBeLogged = !isLogKnown || known.get(id) === "closed";
  if (isHydrated) known.delete(id);
  else known.set(id, "opened");
  if (mayBeLogged) append(openedLine(id));
}
