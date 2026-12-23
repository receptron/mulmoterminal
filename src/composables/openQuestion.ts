import { reactive } from "vue";
import { isRecord } from "../../common/isRecord";
import {
  isAnswerFailure,
  isAskQuestionEvent,
  QUESTION_SURFACE_PARAM,
  type AnswerFailure,
  type AnswerRequestBody,
  type AskQuestionEvent,
  type OpenQuestionResponse,
} from "../../common/askQuestion";
import { fetchWithTimeout } from "../utils/fetchWithTimeout";
import { remoteSessionAddressOf } from "../../common/remoteHosts";
import { pathOnHost } from "../components/remoteCell";

const REQUEST_TIMEOUT_MS = 5000;
// Typed key by key, with a pause and a run of tmux for each: many picks take their time on a busy machine.
const ANSWER_TIMEOUT_MS = 30_000;
const HTTP_SERVER_ERROR = 500;

// A session is named by its key: the bare id for this machine's, `host/id` for a remote one (#3506),
// whose dialog is read and answered on its host. What the host answers names its own bare id, so
// the dialog is handed back under the key it was asked by.
//
// `surface` names the client when it is not the pane (CHAT_SURFACE): the host serves the chat view
// whatever `questionPaneEnabled` says.
const questionPath = (key: string, suffix = "", surface?: string): string => {
  const remote = remoteSessionAddressOf(key);
  const id = remote?.id ?? key;
  const query = surface ? `?${QUESTION_SURFACE_PARAM}=${encodeURIComponent(surface)}` : "";
  return pathOnHost(remote?.host, `/api/question/${encodeURIComponent(id)}${suffix}${query}`);
};

// What the question pane's channel cannot tell a browser that arrived late: the dialog a session is
// blocked on RIGHT NOW. Pub/sub here is event-only and replays nothing on reconnect, so without
// this a reload between the question and its answer leaves the pane blind to a waiting session —
// and nothing but an arriving question opens that pane.
//
// A failure answers null rather than throwing: this runs on every enlarge, and a session with no
// question open is the ordinary case, so there is nothing to report either way.
export async function fetchOpenQuestion(sessionId: string): Promise<AskQuestionEvent | null> {
  const lookup = await lookUpOpenQuestion(sessionId);
  return lookup.ok ? lookup.question : null;
}

/** The same read, telling a failed lookup apart from "nothing is asked". A caller that must not
 *  type into an open dialog (the board's reply box, #3185) cannot treat the two alike: a lookup that
 *  failed has said nothing about whether one is open. */
/** `dialogPending` is the host saying whether the session is stuck on a dialog at all — false for
 *  Claude Code's idle nudge, which reads "blocked" and asks nothing — or absent where the host did not
 *  say (an older one), which a caller must not read as "no dialog". */
export type OpenQuestionLookup = ({ ok: true } & OpenQuestionResponse) | { ok: false };

/** What the host last said about each session's agent being past its startup screens, kept from
 *  every lookup so that nothing has to ask a second time to know (sessionStarted.ts). No entry
 *  where the host has not said. */
export const startedBySession = reactive(new Map<string, boolean>());

// How many times each session's agent has been restarted from this page. An answer asked for before
// a restart is about the process that is gone, and must not say the replacement has started.
const restarts = new Map<string, number>();

/** The session's agent was restarted: it has not started, whatever was last heard. */
export function noteAgentRestarted(sessionId: string): void {
  restarts.set(sessionId, (restarts.get(sessionId) ?? 0) + 1);
  startedBySession.set(sessionId, false);
}

export async function lookUpOpenQuestion(sessionId: string, surface?: string): Promise<OpenQuestionLookup> {
  const asked = restarts.get(sessionId);
  try {
    const res = await fetchWithTimeout(questionPath(sessionId, "", surface), undefined, REQUEST_TIMEOUT_MS);
    if (!res.ok) return { ok: false };
    const body: unknown = await res.json();
    // Asked before a restart: every field is about the process that is gone, the startup screen
    // included, so it says nothing, as a failed lookup says nothing.
    if (!isRecord(body) || restarts.get(sessionId) !== asked) return { ok: false };
    if (typeof body.started === "boolean") startedBySession.set(sessionId, body.started);
    return {
      ok: true,
      question: isAskQuestionEvent(body.question) ? { ...body.question, sessionId } : null,
      // Present only when the host said: a caller reads its absence as "not known".
      ...(typeof body.dialogPending === "boolean" ? { dialogPending: body.dialogPending } : {}),
      // Whether that "not a dialog" is the idle nudge, or a turn that went on after its dialog.
      ...(typeof body.idleNudge === "boolean" ? { idleNudge: body.idleNudge } : {}),
      ...(typeof body.started === "boolean" ? { started: body.started } : {}),
      ...(body.startup === true ? { startup: true } : {}),
    };
  } catch {
    return { ok: false };
  }
}

// Answering goes through the HOST (#1685), not the terminal socket: it is the side that knows
// whether the dialog is still open, and having it build the keystrokes keeps the check and the
// typing in one step. The phone reaches the same code, so a third client would too.
export async function postAnswer(sessionId: string, toolUseId: string, picks: number[][], surface?: string): Promise<AnswerFailure | null> {
  return postToAnswerRoute(sessionId, { toolUseId, picks }, surface);
}

// Answering in the user's own words, through the dialog's `Type something` row (#1693). The same
// route as the buttons, because it is the same act: the host checks the dialog is still the one on
// screen, then types. The words are sanitized there — this is the one thing a client sends that is
// not an index.
export async function postWords(sessionId: string, toolUseId: string, text: string, surface?: string): Promise<AnswerFailure | null> {
  return postToAnswerRoute(sessionId, { toolUseId, text }, surface);
}

async function postToAnswerRoute(sessionId: string, body: AnswerRequestBody, surface?: string): Promise<AnswerFailure | null> {
  try {
    const res = await fetchWithTimeout(
      questionPath(sessionId, "/answer", surface),
      { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) },
      ANSWER_TIMEOUT_MS,
    );
    if (res.ok) return null;
    const answered: unknown = await res.json();
    if (isRecord(answered) && isAnswerFailure(answered.reason)) return answered.reason;
    // An error of the way there (a remote host that did not answer in time) says nothing of what was typed.
    return res.status >= HTTP_SERVER_ERROR ? "partial" : "unwritable";
  } catch {
    // No answer, or one cut short: the host may have typed a part of it, or all.
    return "partial";
  }
}

// Sessions a chat has been told are at a startup screen (`startup` in a lookup).
const heldAtStartup = new Set<string>();

/** Whether `lookup` is the first to say that a startup screen the chat was held on is gone. The
 *  agent posts its first hook then, but the session's status does not move, so the chat has
 *  nothing else to release it by. Asked by the chat as it applies each lookup. */
export function startupPassed(sessionId: string | null, lookup: Extract<OpenQuestionLookup, { ok: true }>): boolean {
  if (!sessionId) return false;
  const was = heldAtStartup.has(sessionId);
  if (lookup.startup === true) heldAtStartup.add(sessionId);
  else heldAtStartup.delete(sessionId);
  return was && lookup.startup !== true;
}
