// The sessions the server closed (#4216). A page hears of a close once and keeps it in memory, so a cell that missed the
// notice, or was reloaded after it, is told here when it connects.
import { promises as fs } from "node:fs";
import path from "node:path";
import { MULMOTERMINAL_HOME } from "../config/env.js";
import { hasErrnoCode, messageOf } from "../errors.js";
import { closedLine, openedLine, parseClosedLog } from "./closed-session-rules.js";
import { trackPersistQueue } from "./reaping/persist-drain.js";

const CLOSED_SESSIONS_FILE = path.join(MULMOTERMINAL_HOME, "closed-sessions.log");

/** `closed` is in the log. `ended` is known here only. */
const known = new Map<string, "closed" | "ended">();
/** Opened while the log was still being read, which outranks a close in it. */
const openedEarly = new Set<string>();

// The closes are numbered as they come: a later one has a higher number, whatever the clock says.
let lastClose = 0;
const closeOf = new Map<string, number>();
/** By the name the page gave the opening: the last close there was when it was first heard of. */
const openings = new Map<string, number>();

/** By a session the page was told of in place of the one it asked for: that one. Until it starts or is closed
 *  it goes when that one does. Not kept over a restart. */
const standInFor = new Map<string, string>();

let isHydrated = false;
/** The log may hold a close that `known` lacks. From then on every session that runs again takes back one it may have there. */
let isLogInDoubt = false;
export const closedSessionsHydrated: Promise<void> = (async () => {
  try {
    const logged = parseClosedLog(await fs.readFile(CLOSED_SESSIONS_FILE, "utf8"));
    logged.forEach((id) => (openedEarly.has(id) ? append(openedLine(id)) : known.set(id, "closed")));
  } catch (err) {
    if (!hasErrnoCode(err) || err.code !== "ENOENT") {
      isLogInDoubt = true;
      openedEarly.forEach((id) => append(openedLine(id)));
      console.error(`[closed-sessions] could not read ${CLOSED_SESSIONS_FILE}: ${messageOf(err)}`);
    }
  }
  isHydrated = true;
})();

let persist: Promise<void> = Promise.resolve();
trackPersistQueue(() => closedSessionsHydrated.then(() => persist));
function append(line: string): void {
  persist = persist
    .then(() => fs.mkdir(MULMOTERMINAL_HOME, { recursive: true }))
    .then(() => fs.appendFile(CLOSED_SESSIONS_FILE, line))
    .catch((err) => {
      isLogInDoubt = true;
      console.error(`[closed-sessions] could not write ${CLOSED_SESSIONS_FILE}: ${messageOf(err)}`);
    });
}

export const isSessionClosed = (id: string): boolean => known.has(id);

/** The number of the last close there was. */
export const closesSoFar = (): number => lastClose;
/** The number of this session's last close, 0 for none since the server started. */
export const lastCloseOf = (id: string): number => closeOf.get(id) ?? 0;
function countClose(id: string): void {
  lastClose += 1;
  closeOf.set(id, lastClose);
  standInFor.delete(id);
}

/** The page has been told of `id` in place of `requested`, and asks for it next, started or not. */
export function rememberStandIn(id: string, requested: string): void {
  standInFor.set(id, requested);
}
function closeStandIns(closed: string, close: (id: string) => void): void {
  const waiting = [...standInFor].filter(([, requested]) => requested === closed).map(([id]) => id);
  waiting.forEach(close);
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
  closeStandIns(id, rememberSessionEnded);
}

/** Somebody asked for the session to end and its cell to go. */
export function rememberSessionClosed(id: string): void {
  countClose(id);
  openedEarly.delete(id);
  known.set(id, "closed");
  append(closedLine(id));
  closeStandIns(id, rememberSessionClosed);
}

/** The session runs again, whichever way it was opened. */
export function forgetSessionClosed(id: string): void {
  const mayBeLogged = isLogInDoubt || known.get(id) === "closed";
  known.delete(id);
  standInFor.delete(id);
  if (!isHydrated) openedEarly.add(id);
  if (mayBeLogged) append(openedLine(id));
}
