import { keysForAnswers, keysToAnswerInWords, openQuestionOf, type AnswerFailure, type AnswerResult, type RecordedCall } from "../../common/askQuestion.js";
import { openPermissionOf, permissionKeyFor, type PermissionAsk } from "./permissionPrompt.js";

// Answering a live AskUserQuestion dialog, from whichever client asked (#1685).
//
// The rule that makes this safe, and the reason it is one function rather than a route: **the
// bytes written to the PTY are never the caller's**. A client sends the option indexes it chose;
// keysForAnswers turns those into keystrokes, and it refuses picks that do not fit the questions.
// So a phone — or anything else reaching the host — cannot deliver a control byte by asking for
// one. That is #781's trust boundary, drawn tighter.
//
// Checking and writing belong together for the same reason they are atomic here: between "is this
// dialog still open" and the first keystroke, the user may have answered it in the terminal, and
// keys aimed at a dialog that has closed reach the prompt underneath — where an arrow walks the
// input history and Enter submits what it found.

// One answer at a time per session, held across the check AND the whole key sequence.
//
// The check and the typing are only atomic together. Two clients — the pane and the phone, which
// is the pair this change exists to create — can both read the dialog as `running`, and their
// paced keystrokes then interleave: the first stream commits the dialog and the second's leftovers
// land at the prompt underneath, where an arrow reaches the input history and Enter runs it. That
// is the outcome the toolUseId check was meant to prevent, so the check alone is not enough.
//
// In-process is the right scope: the PTY table it writes to is this process's.
const answering = new Set<string>();

// What we have already answered, until the record catches up.
//
// The lock above is released at the last keystroke, but the tool-call close arrives later — the
// terminal has to process that final Enter and Claude has to report it. Until then openQuestionOf
// still calls the dialog `running`, so a second request would pass the check and type its sequence
// into whatever the screen became. Refusing a toolUseId we have already answered closes that window
// without holding a lock for an unbounded time (nothing guarantees the close ever arrives).
//
// Held until the record moves on — which the next request for that session observes — and dropped
// with the session itself (forgetAnsweredQuestion, called from reap — and ONLY from there: a client
// that disconnects while tmux keeps running leaves the same dialog on the same screen).
//
// Neither a count nor a clock bounds it, and both were tried: a cap evicts whichever claim is
// OLDEST, which is exactly the one still waiting for its close, and a TTL releases a claim while
// the host still reports that dialog open — each reopening the window this shuts. What genuinely
// ends a claim's usefulness is the session going away, so that is what ends it. One short string
// per live session, and sessions are already bounded by the pty table.
const submitted = new Map<string, string>();

/** The session is gone; so is anything we remembered about answering its questions. */
export const forgetAnsweredQuestion = (sessionId: string): void => {
  submitted.delete(sessionId);
};

export interface AnswerQuestionDeps {
  /** The session's recorded tool calls — what openQuestionOf reads the live dialog out of. */
  callsOf: (sessionId: string) => Promise<readonly RecordedCall[]>;
  /** Write to the session's live PTY. False when this process holds none. */
  write: (sessionId: string, chunk: string) => boolean;
  /** How many times anything ELSE has typed into this session — see write-to-session.ts. */
  otherWriteCount: (sessionId: string) => number;
  /** Between keystrokes: the dialog rebuilds itself between questions (#1679). */
  pause: (ms: number) => Promise<void>;
  gapMs: number;
}

export interface AnswerQuestionRequest {
  sessionId: string;
  /** The dialog the caller believes it is answering. Stale ids are refused, never guessed at. */
  toolUseId: string;
  /** Chosen option indexes, one entry per question. Absent when declining. */
  picks?: readonly (readonly number[])[] | undefined;
  /** Answer in the user's own words, through the dialog's `Type something` row (#1693). Sanitized
   *  before it reaches the terminal: this is the one thing a client sends that is not an index. */
  text?: string | undefined;
}

// Abandoned the moment anything else types into this session. The lock above keeps two ANSWERS
// apart; this is what keeps an answer out of the way of the person at the keyboard, who can close
// the dialog inside one of these pauses and leave the rest of the sequence aimed at a prompt.
/** How far a sequence got, because stopping PART WAY is a different situation from not starting. */
interface Sent {
  keys: number;
  failure: AnswerFailure | null;
}

const sendPaced = async (deps: AnswerQuestionDeps, sessionId: string, keys: readonly string[]): Promise<Sent> =>
  keys.reduce<Promise<Sent>>(
    async (previous, key) => {
      const sofar = await previous;
      if (sofar.failure) return sofar;
      await deps.pause(deps.gapMs);
      // Against ZERO, not a baseline read here: counting starts when the answer is claimed, which
      // is BEFORE the dialog is read. A keystroke during that read is one this answer must yield to
      // just as much as one between its keys — a baseline taken afterwards would fold it in and let
      // the sequence carry on into a dialog the user had already closed.
      if (deps.otherWriteCount(sessionId) !== 0) return { ...sofar, failure: "closed" };
      if (!deps.write(sessionId, key)) return { ...sofar, failure: "unwritable" };
      return { keys: sofar.keys + 1, failure: null };
    },
    Promise.resolve<Sent>({ keys: 0, failure: null }),
  );

const answerHeld = async (deps: AnswerQuestionDeps, { sessionId, toolUseId, picks, text }: AnswerQuestionRequest): Promise<AnswerResult> => {
  const open = openQuestionOf(await deps.callsOf(sessionId), sessionId);
  const openId = open?.toolUseId ?? null;
  const claimed = submitted.get(sessionId) ?? null;
  // The record has moved on to another dialog (or none): what we answered is history now.
  if (claimed !== openId) submitted.delete(sessionId);
  if (!open || openId !== toolUseId || claimed === toolUseId) return { ok: false, reason: "closed" };
  // Anything typed since this dialog appeared — before this request as much as during it — means
  // the dialog is no longer the one these keystrokes were computed for. It may have been answered,
  // cancelled, or merely moved; from here they are indistinguishable, and all three make a sequence
  // built from the recorded question wrong.
  if (deps.otherWriteCount(sessionId) !== 0) return { ok: false, reason: "closed" };
  const keys = text === undefined ? keysForAnswers(open.questions, picks ?? []) : keysToAnswerInWords(open.questions, text);
  if (!keys) return { ok: false, reason: "bad-picks" };
  // The questions come from the HOST's own record of the dialog, not from the request: a caller
  // cannot widen its picks by describing a different question than the one on screen.
  const sent = await sendPaced(deps, sessionId, keys);
  // Claimed whenever ANY key went out, not only on success. A sequence that stopped part way has
  // already moved the dialog's cursor and may have ticked boxes; a retry would compute a fresh
  // sequence from the state it assumes rather than the one the dialog is in, and commit an answer
  // nobody chose. From here the dialog can only be finished at the keyboard.
  if (sent.keys > 0) submitted.set(sessionId, toolUseId);
  if (!sent.failure) return { ok: true };
  return { ok: false, reason: sent.keys > 0 ? "partial" : sent.failure };
};

export async function answerQuestion(deps: AnswerQuestionDeps, request: AnswerQuestionRequest): Promise<AnswerResult> {
  // The loser is told `closed` rather than "busy": from its side the dialog IS about to be gone,
  // and that is the one outcome a client already knows to treat as ordinary rather than an error.
  if (answering.has(request.sessionId)) return { ok: false, reason: "closed" };
  answering.add(request.sessionId);
  try {
    return await answerHeld(deps, request);
  } finally {
    answering.delete(request.sessionId);
  }
}

export interface AnswerPermissionDeps {
  callsOf: AnswerQuestionDeps["callsOf"];
  /** What the session's last PermissionRequest hook said, if it is still current. */
  askOf: (sessionId: string) => PermissionAsk | undefined;
  /** The session's screen as plain text, read right before the key goes out. */
  screenOf: (sessionId: string) => Promise<string>;
  write: AnswerQuestionDeps["write"];
  otherWriteCount: AnswerQuestionDeps["otherWriteCount"];
}

export interface AnswerPermissionRequest {
  sessionId: string;
  toolUseId: string;
  allow: boolean;
}

// The screen is the only witness to a denial or an Esc: neither sends a hook, so the record can
// still call the call `running` after the dialog has gone. A dialog not on screen is `closed`.
const answerPermissionHeld = async (deps: AnswerPermissionDeps, { sessionId, toolUseId, allow }: AnswerPermissionRequest): Promise<AnswerResult> => {
  const open = openPermissionOf(await deps.callsOf(sessionId), deps.askOf(sessionId), sessionId);
  const openId = open?.toolUseId ?? null;
  const claimed = submitted.get(sessionId) ?? null;
  if (claimed !== openId) submitted.delete(sessionId);
  if (!open || openId !== toolUseId || claimed === toolUseId) return { ok: false, reason: "closed" };
  if (deps.otherWriteCount(sessionId) !== 0) return { ok: false, reason: "closed" };
  const key = permissionKeyFor(await deps.screenOf(sessionId), allow);
  if (!key || deps.otherWriteCount(sessionId) !== 0) return { ok: false, reason: "closed" };
  if (!deps.write(sessionId, key)) return { ok: false, reason: "unwritable" };
  submitted.set(sessionId, toolUseId);
  return { ok: true };
};

/** Answer a session's live permission dialog with Yes or No (#4027) — one digit key, never bytes the
 *  caller chose. Shares answerQuestion's lock and claim: one dialog at a time, whichever kind. */
export async function answerPermission(deps: AnswerPermissionDeps, request: AnswerPermissionRequest): Promise<AnswerResult> {
  if (answering.has(request.sessionId)) return { ok: false, reason: "closed" };
  answering.add(request.sessionId);
  try {
    return await answerPermissionHeld(deps, request);
  } finally {
    answering.delete(request.sessionId);
  }
}
