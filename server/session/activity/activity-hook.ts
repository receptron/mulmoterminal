import type { PushKind } from "../../../common/pushKinds.js";
import { DIALOG_EVENT } from "../../../common/dialogEvent.js";

// Pure decision for a Claude activity hook (UserPromptSubmit / Stop / Notification).
//
// `active` = this session is the user's actively-viewed pane: the single-view open
// session, or a focused/zoomed grid cell. An active pane never raises the attention
// flag (the user is already looking at it). A grid cell the user is NOT focused on is
// inactive even though its socket is attached, so it can surface `blocked` (Notification)
// or `done` (Stop) among its siblings — the whole point of the parallel grid.
//
// Extracted from index.ts so the grid attention semantics are unit-testable; the
// caller applies the effects via setWorking/setWaiting (which publish + arm reaps).

// `dialog` is a Notification that may hold a dialog open. It is not `waiting: true`: that is a no-op
// when the flag is already set, and an unread finished turn leaves it set into the next turn, so the
// dialog would keep reading "done". The idle nudge stays a plain `waiting` — over an unread
// turn it must not turn "done" into "blocked".
// `background` is how many background tasks the turn left running (#3977), set from the Stop that reports it.
export type ActivityEffect = { kind: "working" | "waiting"; value: boolean } | { kind: "dialog" } | { kind: "background"; count: number };

/** What a hook body says beyond its event: the background tasks a Stop lists (undefined when it
 *  lists none — an older Claude Code, another agent), and whether a subagent fired it. */
export interface TurnFacts {
  backgroundTasks?: number | undefined;
  subagent?: boolean;
  /** The session's last turn is on record as having left tasks running, waited for or not. turn-leftovers.ts decides what the idle nudge means then. */
  hasLeftovers?: boolean;
}

// A prompt starts a turn and a tool call is the middle of one — both mean the session is
// working right now. Tool events matter beyond the obvious: `working` is set once at
// UserPromptSubmit and cleared at Stop, so across a long turn nothing re-asserts it. If it
// is ever lost mid-turn (a --watch restart between the prompt and the Stop), the session
// reads idle until it finally stops — unless each tool call puts `working` back. nextActivity
// no-ops when the flag is already true, so this re-asserts only after a loss, never spams.
const WORKING_EVENTS = new Set(["UserPromptSubmit", "PreToolUse", "PostToolUse", "PostToolUseFailure"]);
export const isWorkingEvent = (event: string): boolean => WORKING_EVENTS.has(event);

/** Whether a hook begins the main agent's turn, is in the middle of one, or ends it. */
export const startsOrEndsTurn = (event: string, turn: TurnFacts): boolean =>
  event === "Stop" || event === "StopFailure" || (WORKING_EVENTS.has(event) && !turn.subagent);

// Notification types that report something that ALREADY HAPPENED rather than something the user
// must answer. `agent_completed` is the one this was written for: a subagent finishing fires it,
// and treating every Notification as "blocked on you" made a finished subagent flag the cell for
// attention, beep, and push — once per subagent, while the main turn was still running (#874).
// Measured, not assumed: the payload carries `notification_type: "agent_completed"` and no
// `agent_id`, so the TYPE is the only thing that distinguishes it.
//
// A DENYLIST, not an allowlist, and the asymmetry is the reason: Claude Code adds notification
// types over time, an unrecognised one still notifies, and the two failure modes are not equal.
// One spurious ping is an annoyance; a swallowed "your agent is blocked" is exactly what this
// feature exists to prevent, and a user cannot discover a stuck session any other way.
const INFORMATIONAL_NOTIFICATIONS: ReadonlySet<string> = new Set(["agent_completed", "auth_success", "elicitation_complete", "elicitation_response"]);

// A Notification the user should actually be told about. An absent type means an older Claude
// Code that doesn't send one — those keep the previous behaviour rather than going silent.
export function isActionableNotification(notificationType?: string): boolean {
  return !notificationType || !INFORMATIONAL_NOTIFICATIONS.has(notificationType);
}

/** What `nextHookEvent` keeps for an `idle_prompt` Notification: Claude Code sends one after its
 *  input box has sat idle a while. It is actionable for the attention mark — the user is wanted — but
 *  it holds no dialog: the input box is free, which is when a sender may type. */
export const IDLE_PROMPT_EVENT = "Notification:idle_prompt";

const FORM_NOTIFICATION = "elicitation_dialog";
const FORM_OVER_NOTIFICATIONS: ReadonlySet<string | undefined> = new Set(["elicitation_response", "elicitation_complete"]);
/** What `nextHookEvent` keeps while a form an MCP server asked for is open, and once it was answered: nothing else reports
 *  that answer, and a form that is over holds nothing. */
export const FORM_OPEN_EVENT = "Notification:elicitation_dialog";
export const FORM_OVER_EVENT = "Notification:elicitation_over";

/** The newest hook is of a dialog that may still be open. */
export const mayHoldDialog = (newestHookEvent: string | undefined): boolean => newestHookEvent === DIALOG_EVENT || newestHookEvent === FORM_OPEN_EVENT;

/** The newest hook event to keep for a session (#3413): every hook moves it on, whatever flag it
 *  moves, except a Notification that only reports something that already happened — that is not
 *  progress, and must not read as a new block or clear one. "Notification" is kept only for one that
 *  may hold a dialog open (a permission prompt, an elicitation, a type this file does not know).
 *  `anotherOpen`: a dialog is left on the session's record once this hook is counted. */
export function nextHookEvent(previous: string | undefined, event: string, notificationType?: string, anotherOpen = false): string | undefined {
  if (event !== "Notification") return event;
  // A permission prompt may stand under the form, and outlive it.
  if (notificationType === FORM_NOTIFICATION) return previous === DIALOG_EVENT ? previous : FORM_OPEN_EVENT;
  if (previous === FORM_OPEN_EVENT && FORM_OVER_NOTIFICATIONS.has(notificationType)) return anotherOpen ? previous : FORM_OVER_EVENT;
  if (!isActionableNotification(notificationType)) return previous;
  return notificationType === "idle_prompt" ? IDLE_PROMPT_EVENT : event;
}

const notificationEffect = (notificationType?: string): ActivityEffect =>
  notificationType === "idle_prompt" ? { kind: "waiting", value: true } : { kind: "dialog" };

const hasBackgroundWork = (turn: TurnFacts): boolean => (turn.backgroundTasks ?? 0) > 0;

/** Claude Code's idle nudge comes a minute after a Stop even while its background tasks run (#4386). */
export const isNudgeOverLeftovers = (event: string, notificationType: string | undefined, turn: TurnFacts): boolean =>
  event === "Notification" && notificationType === "idle_prompt" && turn.hasLeftovers === true;

// Before the working flag clears, so the reap that edge arms already sees the work it must not kill.
const backgroundEffect = (turn: TurnFacts): ActivityEffect[] =>
  turn.backgroundTasks === undefined ? [] : [{ kind: "background", count: turn.backgroundTasks }];

// A finished turn has unseen output and flags the session for attention UNLESS it's the
// actively-viewed pane — or the turn left background work running: what it said is not the result
// yet, and the Stop of the turn that reports the result is the one that flags (#3977).
const stopEffects = (active: boolean, turn: TurnFacts): ActivityEffect[] =>
  active || hasBackgroundWork(turn)
    ? [{ kind: "working", value: false }]
    : [
        { kind: "waiting", value: true },
        { kind: "working", value: false },
      ];

export function activityHookEffects(event: string, active: boolean, notificationType?: string, turn: TurnFacts = {}): ActivityEffect[] {
  // A subagent's tool call is not the main turn working: a background agent's arrive after its Stop.
  if (isWorkingEvent(event)) return turn.subagent ? [] : [{ kind: "working", value: true }];
  if (event === "Stop") return [...backgroundEffect(turn), ...stopEffects(active, turn)];
  if (isNudgeOverLeftovers(event, notificationType, turn)) return [];
  // A paused turn (Notification) waits on the user, unless it's the actively-viewed pane.
  if (event === "Notification") return active || !isActionableNotification(notificationType) ? [] : [notificationEffect(notificationType)];
  // A turn that ended on an API error sends this INSTEAD of Stop, so without it the working dot
  // stays lit on a session that has stopped. Nothing more: the error is on screen, not output to read.
  if (event === "StopFailure") return [...backgroundEffect(turn), { kind: "working", value: false }];
  return [];
}

// Which kind of Web Push a hook warrants, or null for none. Two events reach the
// phone, and they mean different things to a user glancing at a lock screen:
//   - "finished"  (Stop):         the turn ended, output is waiting to be reviewed.
//   - "waiting"   (Notification): the agent is blocked on input — a permission
//                                 prompt or a question — and answering it from the
//                                 phone actually unblocks work.
// Only "finished" fired before; "waiting" is the one the user is most likely to want
// (they cannot know a session is stuck otherwise). Unlike the attention beep, both
// fire regardless of `active` — the phone is elsewhere. pushEnabled / hidden /
// translation gates stay with the caller.

// A Stop that left background work running is not "finished" for the phone either (#3977).
export function pushKindFor(event: string, notificationType?: string, turn: TurnFacts = {}): PushKind | null {
  if (event === "Stop") return hasBackgroundWork(turn) ? null : "finished";
  if (isNudgeOverLeftovers(event, notificationType, turn)) return null;
  if (event === "Notification") return isActionableNotification(notificationType) ? "waiting" : null;
  return null;
}

// The push title/body for a kind. Pure so the wording is unit-testable without a PTY.
//   finished: "\u2705 <dir>"        body = the prompt/title, or a done fallback
//   waiting:  "\u2753 <dir>"        body = the hook's message (e.g. a permission ask), or a fallback
// `where` is the working-dir basename; `detail` is the session's prompt/title;
// `message` is the Notification hook's own text (empty for a finished turn).
export interface PushText {
  title: string;
  body: string;
}

const clip = (text: string, max: number): string => text.slice(0, max);

// A push body renders as one run of text, but the finished-turn body is now the agent's
// reply — markdown with newlines and indentation. Collapsed, the first 160 characters are
// a sentence; left alone they are ragged fragments with the useful part pushed off the end.
const oneLine = (text: string): string => text.replace(/\s+/g, " ").trim();

// Replace "[text](url)" with "text", scanning rather than matching — the obvious regex
// backtracks (lint bans those, as in the scheduler's time parsing). An unclosed "[" ends
// the scan and the remainder is kept verbatim.
const flattenLinks = (text: string): string => {
  const parts: string[] = [];
  let rest = 0;
  for (let open = text.indexOf("["); open !== -1; open = text.indexOf("[", rest)) {
    const label = text.indexOf("](", open);
    const close = label === -1 ? -1 : text.indexOf(")", label + 2);
    if (close === -1) break;
    parts.push(text.slice(rest, open), text.slice(open + 1, label));
    rest = close + 1;
  }
  parts.push(text.slice(rest));
  return parts.join("");
};

// A lock screen renders no markdown: emphasis arrives as literal asterisks, and a link's
// target spends a third of the 160-character budget on something the user cannot click
// from the text. Heading markers are left alone — "#" also starts an issue number.
const plainText = (text: string): string => flattenLinks(text).replace(/\*\*/g, "");

export function buildPushText(kind: PushKind, where: string, detail: string, message: string, limits: { title: number; body: number }): PushText {
  if (kind === "waiting") {
    return {
      title: clip(`\u2753 ${where}`, limits.title),
      body: clip(oneLine(plainText(message)) || oneLine(plainText(detail)) || "\u5165\u529b\u5f85\u3061\u3067\u3059", limits.body),
    };
  }
  return {
    title: clip(`\u2705 ${where}`, limits.title),
    body: clip(oneLine(plainText(detail)) || "\u30bf\u30b9\u30af\u304c\u5b8c\u4e86\u3057\u307e\u3057\u305f", limits.body),
  };
}

// Which session a hook belongs to, or null when neither source names one usably.
//
// The `x-mt-session` header wins: Claude reissues its own session_id on /clear, while the
// mulmoterminal id is the one hooks must stay attributed to.
//
// This used to say "/clear and /compact". The compact half is not true of the claude here, and a
// feature was built on it before anyone checked: across the 95 compacted transcripts on this
// machine, the 61 that had prompts after the compaction ALL kept the same session id — auto-
// compact and manual `/compact` alike (#1749). Measure before relying on the pair again.
//
// BOTH sources are validated against the same UUID shape. The id does not stay inside
// this process — it becomes a Firestore document id (backends/remoteHost/sessionActivity)
// and travels to the phone as push routing, where a value containing "/" would change
// the document path rather than address a session. The rest of the codebase already
// treats a SESSION_ID_RE match as the precondition for using an id as a filename, so
// the fallback has no business being the one place that skips it.
export function resolveHookSessionId(header: unknown, bodyValue: unknown, isValidId: (id: string) => boolean): string | null {
  const usable = (value: unknown): string | null => (typeof value === "string" && isValidId(value) ? value : null);
  return usable(header) ?? usable(bodyValue);
}

/** The id CLAUDE currently calls itself, off the same body — the other half of the sentence above.
 *  It is the key into anything claude wrote under its own id (its prompt history, #1749), and it
 *  stops matching ours the moment a `/clear` or `/compact` reissues it. Same UUID precondition,
 *  for the same reason: an id that fails it is not one to remember under. */
export const claudeOwnSessionId = (bodyValue: unknown, isValidId: (id: string) => boolean): string | null =>
  typeof bodyValue === "string" && isValidId(bodyValue) ? bodyValue : null;

// Which directory a hook's relative paths resolve against. The CLI reports its live cwd in
// the payload, but the PTY table only holds the dir the session was SPAWNED in — that value
// goes stale the moment the session `cd`s. So the payload cwd wins, falling back to the spawn
// dir only when the hook carries none. Shared by every hook path so they can't disagree on
// which directory a relative write (e.g. a `.mulmoterminal.json` live-reload) belongs to.
export function resolveHookCwd(bodyCwd: unknown, spawnCwd: string | undefined): string | undefined {
  return typeof bodyCwd === "string" ? bodyCwd : spawnCwd;
}
