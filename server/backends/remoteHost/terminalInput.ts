// Typing into a live session from the phone (#445). The wire side is one string;
// everything that makes it land correctly in a TUI lives here so it can be tested
// without a PTY.
//
// Four things matter; the first three are learned behaviour from the spawn paths in
// server/index.ts:
//
//   1. Sanitize first. The text arrives from a phone, so it is untrusted: an
//      embedded bracketed-paste terminator (\e[201~) or a bare ESC/Ctrl-C would
//      break out of the paste and run as control input on the host's terminal.
//   2. Wrap in bracketed paste, so a TUI treats it as pasted text rather than
//      keystrokes it might interpret one by one.
//   3. Send the submitting Enter as a SEPARATE write a beat later — Claude's TUI
//      drops a CR that arrives while it is still committing the paste.
//   4. For a CLAUDE session, end the pasted line with a space (submittableLine) so no
//      completion menu is open when that Enter lands. An open menu takes the key for
//      itself: it eats the ESC of an ESC+CR submit, and the `@path` picker eats even a
//      plain CR — which is why the guard is not scoped to the reversed submit mapping.
//      Claude-only because anywhere else that space is real input: a shell line ending
//      in `\` escapes the newline, and with a space appended it runs instead.

import type { SessionAgent } from "../../../common/sessionAgent.js";
import { submittableLineForAgent } from "../../../common/terminalSubmit.js";
import { PASTE_END, PASTE_START } from "../../../common/bracketedPaste.js";
import type { WriteOutcome } from "../../infra/process/write-outcome.js";
import { sanitizeTerminalLines } from "../../../common/terminalLines.js";

// Strip ALL control bytes (C0/C1 — ESC, Ctrl-C, CR/LF, and an embedded
// bracketed-paste terminator). Only printable text survives, whitespace collapsed.
// eslint-disable-next-line no-control-regex -- intentional: match terminal control bytes (C0/C1) to strip them
const CONTROL_BYTES_RE = /[\u0000-\u001F\u007F-\u009F]+/g;

// The closing `.trim()` is load-bearing, not cosmetic: a control byte becomes a SPACE (so `a\nb`
// cannot become `ab`), which manufactures whitespace the sender never typed — `"\x03"` arrives as
// `" "`. Trimming is what turns that into `""`, and `""` is what lets the caller reject text with
// nothing printable in it rather than submit an empty turn on the host; a leading space would also
// reach a shell for real (`HISTCONTROL=ignorespace`). Text that needs to END in a space to submit
// gets that from submittableLine, AFTER this emptiness decision — never by trimming less (#1142).
export const sanitizeTerminalInput = (text: string): string => text.replace(CONTROL_BYTES_RE, " ").replace(/\s+/g, " ").trim();

// An agent's input box keeps whatever the user typed on the host until they submit it,
// so a paste lands AFTER that draft and the two are submitted merged — "yes I already
// typed this" + "ok" arrives as "yes I already typedthisok" (#572). Ctrl-C empties the
// box in one keystroke; Ctrl-U and Ctrl-A/Ctrl-K only clear the current VISUAL row and
// leave a wrapped draft behind, and Esc does nothing to it. Measured against a live
// Claude TUI, which also showed the clear can ride in the SAME write as the paste (no
// extra delay) and is a no-op on an already-empty box.
export const CLEAR_BOX = "\x03";

// Who may have their box cleared. Ctrl-C is destructive everywhere the host cannot
// vouch for the session's state — mid-turn it interrupts the turn, and in a shell it
// kills whatever is running — so this says yes only for a Claude the host has SEEN
// finish a turn.
//
// `working === false`, not `!== true`: a missing activity record means nobody has
// reported on this session yet, which is emphatically not the same as idle. A session
// spawned with an initialPrompt runs its first turn before any hook has fired
// (spawn-claude.ts), and setWorking(id, false) doesn't even create a record — so
// "unknown" covers a live turn, and reading it as idle would interrupt one.
//
// Codex is excluded despite its TUI clearing identically: nothing calls setWorking for
// a codex session (only Claude's activity hooks do), so `working` never turns true there
// and "idle" would be a guess. Include it once its turn state is tracked.
export const canClearInputBox = (agent: SessionAgent | null | undefined, working: boolean | undefined): boolean => agent === "claude" && working === false;

// Matches DRAFT_SUBMIT_MS in server/index.ts: the same TUI, the same reason.
export const SUBMIT_DELAY_MS = 150;

export interface TerminalInputDeps {
  // Write a chunk to the session's terminal. "refused" when no PTY is attached in this
  // process — a tmux session that outlived a restart is viewable (capture-pane) but
  // not writable from here.
  writeToSession: (sessionId: string, chunk: string) => WriteOutcome;
  // For a sender that shows the user the pane they are on: writes there where it is not the agent's, and refuses otherwise.
  // Asked where `writeToSession` typed nothing; it is given the bare text and a CR.
  writeToPaneInFront?: ((sessionId: string, chunk: string) => WriteOutcome) | undefined;
  // Whether a permission request or a form is open, which an Enter would answer. Asked with a send's own `blocked`.
  dialogOpen?: ((sessionId: string) => Promise<boolean>) | undefined;
  // Told when the agent's input box holds text of ours (from the paste on), and when its Enter was confirmed.
  noteBox?: ((sessionId: string, holdsText: boolean) => void) | undefined;
  // Who a send is for, compared by identity: what was asked before a write says nothing of an agent started since.
  recipient?: ((sessionId: string) => unknown) | undefined;
  // Whether the box can be emptied before pasting (see CLEAR_BOX). True only where the
  // host KNOWS the session is idle, because Ctrl-C mid-turn interrupts the turn and in
  // a shell it kills whatever is running. Omitted means no — the old behaviour of
  // pasting on top of whatever is there.
  canClearBox?: ((sessionId: string) => boolean) | undefined;
  // The byte(s) that SUBMIT for this session (#772). The `terminalSubmit` mapping is the
  // host's Claude binding, so it applies only to Claude sessions — resolved per session id
  // (a shell/codex session in the picker stays on plain CR). Read per send so a config edit
  // applies without a restart. Omitted defaults to CR — the historical behaviour.
  submitSequence?: (sessionId: string) => string;
  // Which agent runs in this session, for the completion-menu guard below — only Claude Code has
  // the menu, and only there is a trailing space not real input (#1142). Omitted, or an agent the
  // host cannot name, means no guard: the bytes stay exactly what the sender wrote.
  sessionAgent?: (sessionId: string) => SessionAgent | undefined;
  // Injected so tests don't wait on real time.
  scheduleSubmit?: (submit: () => void) => void;
  // The per-session chains (see createTerminalInputSender), when another sender shares them. Two
  // senders with a chain map each do not wait on one another, so their sends to one session can
  // interleave as paste, paste, Enter, Enter. Senders that write to the same terminals pass the
  // same map.
  chains?: Map<string, Promise<void>> | undefined;
}

const defaultSchedule = (submit: () => void): void => {
  setTimeout(submit, SUBMIT_DELAY_MS);
};

/** Thrown when a send's `blocked` check says no. The paste may already be in the input box when it
 *  comes from the second check; nothing is submitted either way. */
export class InputBlockedError extends Error {
  /** True when the paste had already landed: the line is sitting in the input box, unsubmitted. */
  readonly afterPaste: boolean;
  constructor(message?: string, afterPaste = false) {
    super(message);
    this.afterPaste = afterPaste;
  }
}

/** Nothing was typed: no terminal here, one that takes no input, or the user's own pane in front of the agent's. */
export class NotTypedError extends Error {
  constructor(sessionId: string) {
    super(`session ${sessionId} has no live terminal on this host, it takes no input now, or another pane than the agent's is in front`);
  }
}

/** The reason for the send was gone right before the paste, so nothing was typed. */
export class GivenUpError extends Error {
  constructor(sessionId: string) {
    super(`session ${sessionId}: whoever asked for this send has gone, so nothing was typed`);
  }
}

/** Text that is or may be in the session's input box, with no word that it was submitted. Sent again it could be there twice. */
export class SubmitLostError extends Error {
  constructor(sessionId: string) {
    super(`session ${sessionId} did not confirm what was typed: the text may be in its input box or already sent, so look there before you send it again`);
  }
}

/** Whether a send that failed with this may have its text in the input box, or already submitted. */
export const mayBeTyped = (err: unknown): boolean => err instanceof SubmitLostError || (err instanceof InputBlockedError && err.afterPaste);

/** What a single send may ask of the sender. */
export interface SendOptions {
  /** Asked right before the paste and again right before the Enter, inside this session's chain.
   *  True stops the send: before the paste nothing is written; before the Enter the line stays in
   *  the input box unsubmitted. The board's reply passes "a question dialog is open" (#3185), since a
   *  dialog can open between a check made earlier and the write. */
  blocked?: () => Promise<boolean>;
  /** Whoever asked for this send has gone, and was told to look before sending again. Asked right before
   *  the paste with no wait in between: true types nothing. Text already in the box still gets its Enter. */
  isGivenUp?: () => boolean;
  /** Keep the text's line breaks (sanitizeTerminalLines) instead of folding it to one line. */
  multiline?: boolean;
}

interface Pasted {
  outcome: WriteOutcome;
  /** Sends the Enter to the pane that is current by then, if it is of the kind the text went to (the agent's, or not). */
  submit: () => WriteOutcome;
  toAgent: boolean;
}

const paste = (deps: TerminalInputDeps, sessionId: string, safe: string): Pasted => {
  const clear = deps.canClearBox?.(sessionId) ? CLEAR_BOX : "";
  const line = submittableLineForAgent(deps.sessionAgent?.(sessionId), safe);
  const outcome = deps.writeToSession(sessionId, `${clear}${PASTE_START}${line}${PASTE_END}`);
  const enter = deps.submitSequence?.(sessionId) ?? "\r";
  if (outcome !== "refused") return { outcome, submit: () => deps.writeToSession(sessionId, enter), toAgent: true };
  const { writeToPaneInFront } = deps;
  const inFront = writeToPaneInFront?.(sessionId, `${PASTE_START}${safe}${PASTE_END}`) ?? "refused";
  if (!writeToPaneInFront || inFront === "refused") throw new NotTypedError(sessionId);
  return { outcome: inFront, submit: () => writeToPaneInFront(sessionId, "\r"), toAgent: false };
};

// Paste, then press Enter a beat later, resolving once the Enter has gone out.
//
// A Claude session's pasted line ends with submittableLine's space, so no completion menu is
// holding the submit byte(s). The space rides INSIDE the paste, where the TUI takes it as text:
// sent after the terminator it would be a keystroke, which an open menu is exactly what reads.
const typeAndSubmit = async (
  deps: TerminalInputDeps,
  sessionId: string,
  safe: string,
  isAnother: () => boolean,
  isBlocked: () => Promise<boolean>,
  isGivenUp: () => boolean,
): Promise<void> => {
  const isHeld = await isBlocked();
  if (isAnother()) throw new NotTypedError(sessionId);
  if (isHeld) throw new InputBlockedError(`session ${sessionId} is blocked from input`);
  if (isGivenUp()) throw new GivenUpError(sessionId);
  const pasted = paste(deps, sessionId, safe);
  if (pasted.toAgent) deps.noteBox?.(sessionId, true);
  await new Promise<void>((resolve) => (deps.scheduleSubmit ?? defaultSchedule)(resolve));
  const isHeldNow = await isBlocked();
  if (isAnother()) throw new SubmitLostError(sessionId);
  if (isHeldNow) {
    if (pasted.outcome !== "written") throw new SubmitLostError(sessionId);
    throw new InputBlockedError(`session ${sessionId} became blocked before its Enter; the line was left unsubmitted`, true);
  }
  // Also after a paste that is not certain: left in the box, it would go out with the next message.
  const submitted = pasted.submit();
  if (pasted.outcome !== "written" || submitted !== "written") throw new SubmitLostError(sessionId);
  if (pasted.toAgent) deps.noteBox?.(sessionId, false);
};

// Types lines into sessions, one at a time per session.
//
// The Enter is deliberately a separate, delayed write, which means two sends that
// overlap would interleave as paste-A, paste-B, CR, CR — the terminal would run the
// two commands merged into one line, then submit an empty one. So each session gets
// a chain: a send waits for the previous send's Enter before its own paste.
// Different sessions never wait on each other.
/** Run `step` after everything already queued for this session, resolving or rejecting with it.
 *  Anything else that writes to the same terminals in order (the chat's Stop) queues here too. */
export function queueOnSession<T>(chains: Map<string, Promise<void>>, sessionId: string, step: () => Promise<T>): Promise<T> {
  // A failed step must not poison the chain for the next one, so the stored link
  // swallows the error; the caller still sees it through `run`.
  const previous = chains.get(sessionId) ?? Promise.resolve();
  const run = previous.then(step);
  const link = run.then(
    () => undefined,
    () => undefined,
  );
  chains.set(sessionId, link);
  // Drop the entry once it is the last one, so sessions don't accumulate forever.
  void link.then(() => {
    if (chains.get(sessionId) === link) {
      chains.delete(sessionId);
    }
  });
  return run;
}

export const createTerminalInputSender = (deps: TerminalInputDeps) => {
  const chains = deps.chains ?? new Map<string, Promise<void>>();

  return async (sessionId: string, text: string, options: SendOptions = {}): Promise<{ sent: boolean }> => {
    const safe = options.multiline ? sanitizeTerminalLines(text) : sanitizeTerminalInput(text);
    if (!safe) {
      throw new Error("text is required");
    }
    // The dialog last: the send's own check may read the disk, and one can open meanwhile.
    const isBlocked = async (): Promise<boolean> => (await options.blocked?.()) === true || (await deps.dialogOpen?.(sessionId)) === true;
    // Whom it is for is settled now: by its turn in the queue another agent may be there, at a screen the sender has not seen.
    const recipient = deps.recipient?.(sessionId);
    const isAnother = (): boolean => deps.recipient?.(sessionId) !== recipient;
    await queueOnSession(chains, sessionId, () => typeAndSubmit(deps, sessionId, safe, isAnother, isBlocked, options.isGivenUp ?? (() => false)));
    return { sent: true };
  };
};
