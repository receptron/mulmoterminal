import { tmuxIsPsmux, tmuxSessionShownBy, tmuxTypeBesideAgent, tmuxTypeIntoSession, tmuxTypeToAgent, tmuxWriteToPane } from "../infra/process/tmux.js";
import type { WriteOutcome } from "../infra/process/write-outcome.js";
import { ptys } from "./registry.js";
import { scanForUserInput } from "../../common/terminalReplies.js";
import { carriesCtrlC, insideCtrlCExitWindow } from "./ctrl-c-exit-window.js";
import { noteUserTypedAtStartup } from "./agent-startup.js";
import { createShownSessionWatch } from "./pty/shown-session.js";

// Write a chunk to a session's live PTY: the phone's typing (#445), and question answers (#1685).
// Only sessions attached in THIS process are writable: a tmux session that outlived a restart is
// still viewable through capture-pane, but we hold no pty to type into.
//
// Its own module rather than a helper in index.ts, because it now has two callers that reach it
// from different directions — the RemoteHost handlers and an /api route — and index.ts is the file
// this repo keeps splitting apart (#548).
//
// Our pty is a tmux CLIENT, and what it is given goes to whatever that client shows: a popup, a prompt, or another session
// it was switched to. So in tmux the session is named instead. psmux is written to through the client.
export const isWrittenByName = (sessionId: string): boolean => Boolean(ptys.get(sessionId)?.tmux) && !tmuxIsPsmux();

// A paste by name closes copy-mode, and tmux tells nobody: the browser's banner and its paste marks go by this.
let onTypedByName: ((sessionId: string) => void) | null = null;
export const setOnTypedByName = (listener: typeof onTypedByName): void => {
  onTypedByName = listener;
};
const byName = (type: typeof tmuxTypeIntoSession, sessionId: string, chunk: string): WriteOutcome => {
  const outcome = type(sessionId, chunk);
  if (outcome !== "refused") onTypedByName?.(sessionId);
  return outcome;
};

const writeVia = (type: typeof tmuxTypeIntoSession, sessionId: string, chunk: string): WriteOutcome => {
  const entry = ptys.get(sessionId);
  if (!entry) return "refused";
  if (isWrittenByName(sessionId)) return byName(type, sessionId, chunk);
  try {
    entry.term.write(chunk);
    return "written";
  } catch {
    return "refused";
  }
};

// What is meant for the agent must not run in a shell the user has open beside it. A shell's own cell has no recorder.
const writeToWhoeverRuns = (sessionId: string, chunk: string): WriteOutcome =>
  writeVia(ptys.get(sessionId)?.recordsExit ? tmuxTypeToAgent : tmuxTypeIntoSession, sessionId, chunk);

// How many times something OTHER than an in-flight answer has typed into this session.
//
// Answering a question takes ~300ms of paced keystrokes (#1685), and the person at the keyboard can
// answer or cancel that same dialog inside one of those pauses. The remaining Down/Enter would then
// reach the prompt underneath and walk its history. No snapshot of the dialog can see that coming:
// the tool-call close arrives asynchronously, well after the screen changed.
//
// So every ordinary writer announces itself, and the count runs from the moment the DIALOG appeared
// — not from when an answer request arrives. Anything typed in between is exactly what makes the
// dialog no longer the one our keystrokes were computed for, whether it answered it, cancelled it,
// or merely moved its cursor; and a count that started at the request could not see it.
//
// A counter rather than a lock, because an answer must not BLOCK the user's own typing — it is the
// answer that yields.
//
// One entry per session with a live question, reset when the next one opens and dropped when the
// session is reaped.
const watched = new Map<string, { openedAs: number; count: number }>();
// Orders the dialogs, the writes and the keys heard of late: a clock can be set back, and two of them can share its tick.
let order = 0;
const nextInOrder = (): number => (order += 1);
// Which dialog the count belongs to. Opening the next one resets the count, so an answer paused
// between keys would read zero again and carry on into the new dialog; it checks this instead.
const opened = new Map<string, number>();
// WHICH dialog the count is for: a question's tool_use_id, or PERMISSION_DIALOG. Both kinds reset one
// count, so an answer to the other kind must not read that zero as "nothing typed into mine".
const owner = new Map<string, string>();

/** Start (or restart) counting for this session's newly opened dialog, `dialog` naming it. */
export const watchOtherWrites = (sessionId: string, dialog: string): void => {
  watched.set(sessionId, { openedAs: nextInOrder(), count: 0 });
  opened.set(sessionId, (opened.get(sessionId) ?? 0) + 1);
  owner.set(sessionId, dialog);
};

/** The dialog the current count belongs to, if any. */
export const watchedDialog = (sessionId: string): string | undefined => owner.get(sessionId);

/** Bumped each time a dialog opens in this session: an answer started under one must not finish under the next. */
export const dialogGeneration = (sessionId: string): number => opened.get(sessionId) ?? 0;

/** Stop counting, and forget the session, also as what another cell shows: it ended, or its process is a new one. */
export const stopWatchingOtherWrites = (sessionId: string): void => {
  watched.delete(sessionId);
  opened.delete(sessionId);
  owner.delete(sessionId);
  partialReply.delete(sessionId);
  shownSessions.forget(sessionId);
};

export const otherWriteCount = (sessionId: string): number => watched.get(sessionId)?.count ?? 0;

// When anything was last typed here, an answer's own keys included: from then on a dialog may be gone with no
// hook to say so (overview/dismissedDialog.ts).
const lastWriteAt = new Map<string, number>();
export const lastWriteMs = (sessionId: string): number | null => lastWriteAt.get(sessionId) ?? null;

// Every write, an answer's keys included, so that a send can see one between its own two.
const writeCounts = new Map<string, number>();
export const writeCount = (sessionId: string): number => writeCounts.get(sessionId) ?? 0;

const countWrite = (sessionId: string): void => {
  writeCounts.set(sessionId, writeCount(sessionId) + 1);
};

const newestWrite = new Map<string, number>();

const noteWrite = (sessionId: string): void => {
  lastWriteAt.set(sessionId, Date.now());
  newestWrite.set(sessionId, nextInOrder());
  countWrite(sessionId);
};

const countForDialog = (sessionId: string): void => {
  const seen = watched.get(sessionId);
  if (seen !== undefined) watched.set(sessionId, { ...seen, count: seen.count + 1 });
};

/** Say that something other than an answer has typed here — for a writer that holds its own pty.
 *  The browser's keystroke path does its own write (it already has the entry, and going through a
 *  registry lookup on every keypress would drop input in any window where the two disagree).
 *  It counts only while an answer is listening; the time is kept always. */
export const noteOtherWrite = (sessionId: string): void => {
  noteWrite(sessionId);
  countForDialog(sessionId);
};

// The tail of a reply that arrived split across frames, per session. The socket breaks where it
// likes, and half of `ESC[?1;2c` matches nothing — judged on its own, each half would read as the
// user typing, which is the false alarm this whole path exists to avoid (#1693).
const partialReply = new Map<string, string>();

// WHEN THE PERSON AT THE KEYBOARD LAST TYPED, per session.
//
// Separate from the counter above because it answers a different question. The counter asks "has
// anything happened since this dialog opened" and is armed only while an answer is in flight; this
// asks "is somebody typing RIGHT NOW", and it has to be answerable at any moment, for any session.
//
// What needs it is unsolicited text — a shared-app watch firing (server/session/shared-app-watches.ts).
// An agent's input box holds whatever the user has typed until they submit, so a paste lands after
// their draft and the two are submitted merged (#572). The phone's own typing empties the box first,
// which it may do because the user asked for that send; nothing the user did not ask for may throw
// their draft away. Waiting for quiet is what is left.
//
// It sees the BROWSER's keystrokes, which is where they come from for a session in the grid. A user
// typing into a tmux attach in another window is invisible here, and this makes no claim about them.
const lastUserInputAt = new Map<string, number>();

/** Milliseconds since the user last typed here, or Infinity if they never have in this process. */
export const msSinceUserInput = (sessionId: string, now = Date.now()): number => {
  const at = lastUserInputAt.get(sessionId);
  return at === undefined ? Number.POSITIVE_INFINITY : now - at;
};

// WHEN A CTRL-C LAST REACHED THE PTY, per session, whoever wrote it: the browser's keys (Stop in the
// chat sends one) and the host's own clears. A clear inside the window that one armed would exit
// Claude Code (ctrl-c-exit-window.ts).
const lastCtrlCAt = new Map<string, number>();

const noteCtrlC = (sessionId: string, chunk: string): void => {
  if (carriesCtrlC(chunk)) lastCtrlCAt.set(sessionId, Date.now());
};

/** Whether a Ctrl-C written to this session now could be the second press that exits Claude Code. */
export const ctrlCWouldExit = (sessionId: string, now = Date.now()): boolean => {
  const at = lastCtrlCAt.get(sessionId);
  return insideCtrlCExitWindow(at === undefined ? Number.POSITIVE_INFINITY : now - at);
};

// Typed into this session from the cell of another one, whose tmux client was switched to it. The session need not have a
// terminal here: it can have lost its own client and still hold its dialog. An Enter is left out of the startup hold: it may
// have been tmux's own, picking the session.
//
// Nor is a Ctrl-C counted as one: it may have gone to a popup over the session, and the host would then take the input box to
// be empty and send the draft in it along.
const setLatest = (clock: Map<string, number>, sessionId: string, at: number): void => {
  clock.set(sessionId, Math.max(at, clock.get(sessionId) ?? 0));
};
interface LateKey {
  at: number;
  typedAs: number;
}
const shownSessions = createShownSessionWatch({
  shownBy: (clientPid) => tmuxSessionShownBy(clientPid),
  noteTyped: (sessionId, { at, typedAs }: LateKey) => {
    setLatest(lastUserInputAt, sessionId, at);
    // Whoever wrote there since must not take it for something typed after that.
    if (typedAs > (newestWrite.get(sessionId) ?? 0)) countWrite(sessionId);
    // What was typed before the dialog opened did nothing to it.
    if (typedAs > (watched.get(sessionId)?.openedAs ?? 0)) countForDialog(sessionId);
  },
  // The screen may close a dialog older than this (dismissedDialog.ts): so not on a guess, nor for one opened in the same tick,
  // which may have come after the key.
  noteReached: (sessionId, { at }) => setLatest(lastWriteAt, sessionId, at - 1),
});

/** Classify one chunk of terminal input and count it if the user produced it. `clientPid` is the tmux client it goes through. */
export const noteInput = (sessionId: string, data: string, clientPid?: number): void => {
  noteCtrlC(sessionId, data);
  const { fromUser, pending } = scanForUserInput(partialReply.get(sessionId) ?? "", data);
  if (pending) partialReply.set(sessionId, pending);
  else partialReply.delete(sessionId);
  if (fromUser) {
    lastUserInputAt.set(sessionId, Date.now());
    noteOtherWrite(sessionId);
    noteUserTypedAtStartup(sessionId, data);
    if (clientPid !== undefined) shownSessions.typedIn(sessionId, clientPid, { at: Date.now(), typedAs: nextInOrder() });
  }
};

/** Teardown for a session that has ended. */
export const forgetUserInputClock = (sessionId: string): void => {
  lastUserInputAt.delete(sessionId);
  lastWriteAt.delete(sessionId);
  writeCounts.delete(sessionId);
  newestWrite.delete(sessionId);
  lastCtrlCAt.delete(sessionId);
};

function counted(sessionId: string, chunk: string, via: (sessionId: string, chunk: string) => WriteOutcome): WriteOutcome {
  const outcome = via(sessionId, chunk);
  // What never arrived moved no dialog and pressed no Ctrl-C.
  if (outcome !== "refused") {
    noteOtherWrite(sessionId);
    noteCtrlC(sessionId, chunk);
  }
  return outcome;
}

/** What the phone types into another pane than the agent's, which it shows while the user is on it. Refused where the
 *  current pane is the agent's, or nobody can say. */
export const writeBesideAgent = (sessionId: string, chunk: string): WriteOutcome =>
  counted(sessionId, chunk, (id, keys) => (ptys.get(id)?.recordsExit && isWrittenByName(id) ? byName(tmuxTypeBesideAgent, id, keys) : "refused"));

/** What the host sends to a session on its own account, or for the chat and the board, which show no terminal. */
export const writeForHost = (sessionId: string, chunk: string): WriteOutcome => counted(sessionId, chunk, writeToWhoeverRuns);

/** The same, only where the agent's pane is alone and takes keys. psmux is written to as before. */
export const writeToAgentPane = (sessionId: string, chunk: string): WriteOutcome =>
  counted(sessionId, chunk, (id, keys) => writeVia(tmuxWriteToPane, id, keys));

/** The keystrokes an answer types. Deliberately NOT counted — it must not interrupt itself. */
export const writeAnswerKey = (sessionId: string, chunk: string): WriteOutcome => {
  const outcome = writeToWhoeverRuns(sessionId, chunk);
  if (outcome !== "refused") noteWrite(sessionId);
  return outcome;
};
