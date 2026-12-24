import type { WriteOutcome } from "../infra/process/write-outcome.js";
import { keysForAnswers, keysToAnswerInWords, openQuestionOf, type AnswerFailure, type AnswerResult, type RecordedCall } from "../../common/askQuestion.js";
import { PERMISSION_DIALOG, openPermissionOf, permissionKeyFor, type PermissionAsk, type PermissionPrompt } from "./permissionPrompt.js";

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
// Replaced by the next claim, and otherwise dropped with the session itself (forgetAnsweredQuestion, called from reap — and ONLY from there: a client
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
  /** Types into the session, and says whether that is certain. */
  write: (sessionId: string, chunk: string) => WriteOutcome;
  /** How many times anything ELSE has typed into this session — see write-to-session.ts. */
  otherWriteCount: (sessionId: string) => number;
  /** Which dialog that count is for — bumped when the next one opens (write-to-session.ts). */
  dialogGeneration: (sessionId: string) => number;
  /** Which dialog the count is for: an answer to any other one must not trust it. */
  watchedDialog: (sessionId: string) => string | undefined;
  /** Asked before every key too: false refuses the answer, or stops it where it is. Absent, the record
   *  and the watch above decide alone. */
  stillOpen?: ((sessionId: string, toolUseId: string) => boolean) | undefined;
  /** What an answer that something came between before its first key is called, asked then. "closed" when left out. */
  refusedAs?: (() => AnswerFailure) | undefined;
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
/** How far a sequence got, a key that may have arrived counted, because stopping PART WAY is a different situation from not starting. */
interface Sent {
  keys: number;
  failure: AnswerFailure | null;
}

// Something else typed since this dialog opened, or another dialog has opened since the answer began.
const interrupted = (deps: Pick<AnswerQuestionDeps, "otherWriteCount" | "dialogGeneration">, sessionId: string, generation: number): boolean =>
  deps.otherWriteCount(sessionId) !== 0 || deps.dialogGeneration(sessionId) !== generation;

const closedSince = (deps: AnswerQuestionDeps, sessionId: string, toolUseId: string): boolean => deps.stillOpen?.(sessionId, toolUseId) === false;

const refusal = (deps: AnswerQuestionDeps): AnswerFailure => deps.refusedAs?.() ?? "closed";

const sendPaced = async (
  deps: AnswerQuestionDeps,
  { sessionId, toolUseId }: AnswerQuestionRequest,
  keys: readonly string[],
  generation: number,
): Promise<Sent> =>
  keys.reduce<Promise<Sent>>(
    async (previous, key) => {
      const sofar = await previous;
      if (sofar.failure) return sofar;
      await deps.pause(deps.gapMs);
      // Against ZERO, not a baseline read here: counting starts when the answer is claimed, which
      // is BEFORE the dialog is read. A keystroke during that read is one this answer must yield to
      // just as much as one between its keys — a baseline taken afterwards would fold it in and let
      // the sequence carry on into a dialog the user had already closed.
      if (interrupted(deps, sessionId, generation) || closedSince(deps, sessionId, toolUseId)) return { ...sofar, failure: refusal(deps) };
      const outcome = deps.write(sessionId, key);
      if (outcome === "refused") return { ...sofar, failure: "unwritable" };
      return { keys: sofar.keys + 1, failure: outcome === "unsure" ? "unwritable" : null };
    },
    Promise.resolve<Sent>({ keys: 0, failure: null }),
  );

// The count belongs to ANOTHER dialog, so its zero says nothing about this one. No watch at all is a
// different case: a host restart forgets every watch while the question stays open in tmux, and
// that reads as nothing typed since, as it did before watches had owners.
const watchedByAnother = (deps: AnswerQuestionDeps, sessionId: string, toolUseId: string): boolean => {
  const owner = deps.watchedDialog(sessionId);
  return owner !== undefined && owner !== toolUseId;
};

const answerHeld = async (deps: AnswerQuestionDeps, { sessionId, toolUseId, picks, text }: AnswerQuestionRequest): Promise<AnswerResult> => {
  const generation = deps.dialogGeneration(sessionId);
  const open = openQuestionOf(await deps.callsOf(sessionId), sessionId);
  // Never cleared here: a refusal says nothing about whether the claimed call has ended, and the
  // permission path shares this claim — clearing it on its own reading would reopen that dialog.
  if (!open || open.toolUseId !== toolUseId || submitted.get(sessionId) === toolUseId) return { ok: false, reason: "closed" };
  // Anything typed since this dialog appeared — before this request as much as during it — means
  // the dialog is no longer the one these keystrokes were computed for. It may have been answered,
  // cancelled, or merely moved; from here they are indistinguishable, and all three make a sequence
  // built from the recorded question wrong.
  if (interrupted(deps, sessionId, generation) || watchedByAnother(deps, sessionId, toolUseId) || closedSince(deps, sessionId, toolUseId))
    return { ok: false, reason: refusal(deps) };
  const keys = text === undefined ? keysForAnswers(open.questions, picks ?? []) : keysToAnswerInWords(open.questions, text);
  if (!keys) return { ok: false, reason: "bad-picks" };
  // The questions come from the HOST's own record of the dialog, not from the request: a caller
  // cannot widen its picks by describing a different question than the one on screen.
  const sent = await sendPaced(deps, { sessionId, toolUseId }, keys, generation);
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

/** What says whether a permission dialog is still the one a check started under. */
export interface PermissionStateDeps {
  /** What the session's last PermissionRequest hook said, if it is still current. */
  askOf: (sessionId: string) => PermissionAsk | undefined;
  otherWriteCount: AnswerQuestionDeps["otherWriteCount"];
  dialogGeneration: AnswerQuestionDeps["dialogGeneration"];
  watchedDialog: AnswerQuestionDeps["watchedDialog"];
}

export interface AnswerPermissionDeps extends PermissionStateDeps {
  callsOf: AnswerQuestionDeps["callsOf"];
  /** The session's screen as plain text, read right before the key goes out. */
  screenOf: (sessionId: string) => Promise<string>;
  /** Whether a key written NOW reaches the program, judged beside the write. */
  takesKeys: (sessionId: string) => boolean;
  write: AnswerQuestionDeps["write"];
}

export interface AnswerPermissionRequest {
  sessionId: string;
  toolUseId: string;
  allow: boolean;
}

/** Whether this dialog has already been answered from here — it is then no longer offered. */
export const isAnswered = (sessionId: string, toolUseId: string): boolean => submitted.get(sessionId) === toolUseId;

/** What a permission check was started under: a later check passes only while both still hold. */
export interface PermissionWitness {
  ask: PermissionAsk | undefined;
  generation: number;
}

export const witnessPermission = (deps: PermissionStateDeps, sessionId: string): PermissionWitness => ({
  ask: deps.askOf(sessionId),
  generation: deps.dialogGeneration(sessionId),
});

/** The permission dialog that is still the one `witness` saw: the same ask, its call still the last
 *  and running, not answered from here, and nothing typed or opened since. SYNCHRONOUS on purpose —
 *  given the calls already in hand, nothing can change between this and the write beside it. */
export const currentPermission = (
  deps: PermissionStateDeps,
  sessionId: string,
  witness: PermissionWitness,
  calls: readonly RecordedCall[],
): PermissionPrompt | null => {
  const { ask, generation } = witness;
  if (!ask || deps.askOf(sessionId) !== ask || deps.watchedDialog(sessionId) !== PERMISSION_DIALOG || interrupted(deps, sessionId, generation)) return null;
  const open = openPermissionOf(calls, ask, sessionId);
  return open && !isAnswered(sessionId, open.toolUseId) ? open : null;
};

// The screen is the only witness to a denial or an Esc: neither sends a hook, so the record can
// still call the call `running` after the dialog has gone. A dialog not on screen is `closed`.
// Everything is checked again AFTER the screen is read: reading it waits, and a hook or a keystroke
// in that wait means the screen in hand is no longer the dialog's.
// A screen that could not be read is one no key is aimed at.
const keyOnScreen = async (deps: AnswerPermissionDeps, sessionId: string, allow: boolean, ask: PermissionAsk): Promise<string | null> => {
  try {
    return permissionKeyFor(await deps.screenOf(sessionId), allow, ask);
  } catch {
    return null;
  }
};

const answerPermissionHeld = async (deps: AnswerPermissionDeps, request: AnswerPermissionRequest): Promise<AnswerResult> => {
  const { sessionId, toolUseId, allow } = request;
  const witness = witnessPermission(deps, sessionId);
  const isTarget = (calls: readonly RecordedCall[]) => currentPermission(deps, sessionId, witness, calls)?.toolUseId === toolUseId;
  if (!witness.ask || !isTarget(await deps.callsOf(sessionId))) return { ok: false, reason: "closed" };
  const key = await keyOnScreen(deps, sessionId, allow, witness.ask);
  // The record is awaited FIRST and everything is judged after it, so no await sits between the
  // last check and the key.
  const calls = await deps.callsOf(sessionId);
  if (!key || !isTarget(calls) || !deps.takesKeys(sessionId)) return { ok: false, reason: "closed" };
  const outcome = deps.write(sessionId, key);
  if (outcome === "refused") return { ok: false, reason: "unwritable" };
  submitted.set(sessionId, toolUseId);
  return outcome === "written" ? { ok: true } : { ok: false, reason: "partial" };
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
