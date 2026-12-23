<script setup lang="ts">
// A cell's session as a CHAT, drawn over the terminal instead of beside it.
//
// The terminal underneath is untouched: the same PTY, the same socket, the same xterm, still
// mounted and still receiving. This only covers it. What is shown is the agent's own transcript —
// the fold the conversation pane and the phone already read — and what is typed goes into the PTY
// through the same GUI submit a header button uses. So this is the phone's way of working a session,
// on the desktop: no screen, a conversation and an input box.
//
// Unlike the conversation pane, this one FOLLOWS: it is the only view of the session while it is up,
// so a snapshot would leave the reader looking at a turn that ended a minute ago.
//
// What it cannot show is anything that exists only as a screen: a permission prompt, a plan
// approval, the trust dialog, a login. An AskUserQuestion dialog is the exception — the host can
// describe it — and it is answered here, whatever `questionPaneEnabled` says: that setting is about
// a panel beside a terminal you can see (CHAT_SURFACE in common/askQuestion.ts). For everything else
// the view says the session is waiting and offers the terminal, which is always one click away.
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import MarkdownProse from "./MarkdownProse.vue";
import QuestionPane from "./QuestionPane.vue";
import { groupTurnRows, toolBlockLabel, type TranscriptBlock } from "./transcriptBlocks";
import type { TranscriptRow, TranscriptTurn, TranscriptView } from "../../common/transcriptView";
import { CHAT_SURFACE, type AnswerFailure, type AskQuestionEvent } from "../../common/askQuestion";
import type { AttentionStatus } from "./attentionStatus";
import { jsonBody } from "../jsonBody";
import { fetchWithTimeout } from "../utils/fetchWithTimeout";
import { transcriptPath } from "./remoteCell";
import { useChatPeekWindow } from "../composables/chatPeekWindow";
import { useChatScroller } from "../composables/chatScroller";
import { lookUpOpenQuestion, postAnswer, postWords, startupPassed, type OpenQuestionLookup } from "../composables/openQuestion";
import { remoteSessionKey } from "../../common/remoteHosts";
import type { ChatSendOutcome } from "../../common/chatSend";
import { readPage, typedOnly } from "./chatPage";
import { blockKey, keyedTurns, startedAtOf } from "./chatTurnKeys";
import { stillPending, turnEnded, withSent, withShown, type PendingEcho, type ShownRows } from "./chatPending";
import { useI18n } from "vue-i18n";
import { useImeAwareEnter } from "../composables/useImeAwareEnter";

const { t } = useI18n();

const props = defineProps<{
  sessionId: string | null;
  cwd: string | null;
  /** The remote host the session runs on, null or absent for this machine. */
  host?: string | null;
  /** Whose turn it is, from the same hooks that colour the cell. */
  status: AttentionStatus;
  /** This cell is the one the user is looking at (enlarged). Becoming so is a reason to read: the
   *  cell marks a finished turn read only once this view has shown it. */
  attended?: boolean;
  /** The message box takes the keyboard on coming up (chatFocus.ts). Off for a mount nobody asked
   *  for — an un-zoom or a reload brings every chat cell up at once. */
  focusOnMount?: boolean;
  /** Has the host type the message into the session (common/chatSend.ts). Anything but `sent`
   *  leaves the draft in the box: `dialog` means the host refused because one is open. */
  send: (text: string) => Promise<ChatSendOutcome>;
  /** The cell has opened a window onto the terminal for the dialog (dialogPeek.ts): the keys
   *  belong there until it is answered. */
  peek?: boolean;
  /** Where that window ends, in px from the top of the cell; null or absent while it is closed. */
  peekBottom?: number | null;
  /** A panel of the cell is drawn over this view: the keys are that panel's. */
  panelOver?: boolean;
  /** Has the host interrupt the running turn (common/chatSend.ts `chatInterruptPath`), resolving
   *  with whether it did. A Stop that did not get there has stopped nothing. */
  interrupt: () => Promise<boolean>;
}>();
const emit = defineEmits<{
  terminal: [];
  /** Why the terminal should be in view, or no longer needs to be (dialogPeek.ts): the session
   *  waits on a `dialog` only the terminal can show, or it is `starting` and no turn has been had. */
  terminalNeeded: [why: "dialog" | "starting", on: boolean];
  /** The conversation was read and drawn, by a read that began with the session in its present
   *  state. What the cell waits for before it marks a finished turn read: a read that failed, or one
   *  that was already out when the turn ended, has not shown the reply. */
  displayed: [];
}>();

/** How often the transcript is re-read while a turn is running. The transcript is written a message
 *  at a time, so anything faster only re-reads the same bytes. */
const FOLLOW_MS = 1500;
/** Reads made after a send regardless of status: the hook that reports "working" arrives after the
 *  prompt is in the transcript, and a view that waited for it would sit on the old page meanwhile. */
const READS_AFTER_SEND = 6;

const turns = ref<TranscriptTurn[]>([]);
const loaded = ref(false);
const failed = ref(false);
/** What is being written. Owned by the cell, so going to the terminal and back — which unmounts
 *  this view — does not throw away a half-written message. */
const draft = defineModel<string>("draft", { default: "" });
/** What the host said about the conversation as a whole, once it has said anything. */
const transcriptStatus = ref<TranscriptView["status"] | null>(null);
/** Stop was pressed and has not reached the host yet. */
const settling = ref(false);
/** What was sent and is not in the transcript yet, shown so the box does not simply empty (chatPending.ts). */
const pending = ref<PendingEcho[]>([]);
/** Why the last message has not been sent. `typed`: a dialog opened before its Enter, so it is finished in the terminal's
 *  input box, and its draft is cleared, since offering it again would type it a second time. */
const sendProblem = ref<"typed" | "failed" | "lost" | null>(null);
/** Stop was pressed and its keys never reached the terminal: the turn is still running. */
const stopFailed = ref(false);
/** WHEN Stop was pressed here, or null. Owned by the cell, like the draft: the view is unmounted
 *  while the terminal is shown, and coming back must not show the turn as running again when the
 *  host — which was never told it ended — still says it is.
 *
 *  A time rather than a flag, so that it is about ONE turn. A prompt submitted in the terminal
 *  while this view was away starts a turn the press had nothing to do with, and the status may not
 *  move to say so (an interrupted turn leaves `working` set). The transcript does: that turn began
 *  after the press. */
const stoppedAt = defineModel<number | null>("stoppedAt", { default: null });
const question = ref<AskQuestionEvent | null>(null);
const answerFailure = ref<AnswerFailure | null>(null);
/** An answer is on its way to the dialog: the question is gone from here and the status has not moved yet. */
const answering = ref(false);
/** The dialog was answered from here and the session has not reported moving on yet. For that
 *  moment it still reads "blocked" with no question to show — which is exactly what a prompt only
 *  the terminal can show looks like, and saying so right after an answer sends the user to a
 *  terminal with nothing in it. Ends when the status moves, when another question arrives, or after
 *  ANSWER_SETTLE_MS: an answer that left the session genuinely stuck must still be reported. */
const answered = ref(false);
let answeredTimer: ReturnType<typeof setTimeout> | null = null;
const ANSWER_SETTLE_MS = 8000;
function setAnswered(on: boolean): void {
  if (answeredTimer !== null) clearTimeout(answeredTimer);
  answeredTimer = null;
  answered.value = on;
  if (on) answeredTimer = setTimeout(() => setAnswered(false), ANSWER_SETTLE_MS);
}
/** A lookup has ANSWERED for the dialog the session is waiting on now: there is one to show, or
 *  there is not. Until then "no question" only means "not asked yet", and saying the prompt can
 *  only be seen in the terminal would be wrong half the time — the buttons are a moment away. */
const questionKnown = ref(false);
/** The dialog answered from here, while the host still reports it open: it returns as soon as the
 *  keys are typed, before the agent has closed the dialog. Its buttons must not come back. */
let answeredToolUseId: string | null = null;
/** The host says the session reads "blocked" without being stuck on anything: Claude Code's idle
 *  nudge raises the same flag as a dialog. Pausing the chat for it would lock the message box of a
 *  session that is simply waiting for a message. */
const idleNudge = ref(false);
/** The session reads "blocked", no dialog is pending, and it is NOT the idle nudge: the dialog it
 *  was blocked on has been answered and the turn has gone on, with the flag still set. A running
 *  turn — to be followed, and asked again each time whether it has opened another dialog. Taking it
 *  for the nudge stopped the reads, and a second question in the same turn was never shown. */
const resumed = ref(false);
/** A message was sent from here while the session read as an idle nudge. The status may not move
 *  for the turn that starts — an interrupted turn leaves `working` set, so the new prompt's report
 *  changes nothing — and then nothing would restart the reads, or the lookups that find a dialog
 *  the turn opens. So from that send until the status does move, the session is treated as running:
 *  followed, and asked each time whether it has become stuck. */
const sentInNudge = ref(false);
/** The host has been asked, since this view came up on this session, whether a dialog is open.
 *
 *  Until it has answered, nothing is sent. The status this view is handed can be behind: a dialog
 *  that opened while the terminal was on screen never raised `blocked`, and although covering the
 *  terminal makes the host raise it, that reaches the browser a moment after the chat is already
 *  taking messages. A message in that moment is typed into the dialog, and its Enter picks the
 *  highlighted option — which can approve something nobody saw. The lookup reads the host's own
 *  record, not the pushed status, so it is the thing to wait for. */
const entryChecked = ref(false);
/** That lookup found a dialog the status does not show yet. Treated as blocked until the status moves. */
const hiddenDialog = ref(false);
const isBlocked = (): boolean => props.status === "blocked" || hiddenDialog.value;

const root = ref<HTMLElement | null>(null);
const scroller = ref<HTMLElement | null>(null);
const input = ref<HTMLTextAreaElement | null>(null);
const openTools = ref(new Set<string>());

// Bumped per session, so a read for the session this view just left cannot land in the next one.
let generation = 0;
let lastBody = "";
let shownRows: ShownRows = new Map();
// Each read is numbered, and one that finishes after a NEWER read has been applied is dropped: two
// reads of one session share a generation, so that check alone lets a slow old answer replace a
// fresh one — and on an idle session nothing would come along to correct it.
let readSeq = 0;
let appliedSeq = 0;
/** Bumped on every change of status. */
let statusEpoch = 0;
// Bumped whenever what the session is asking may have changed: it stopped waiting, the view moved
// to another session, an answer was sent. A lookup that was out across one is about the past.
let questionEpoch = 0;
let lookingUp = false;
let readsOwed = 0;
let timer: ReturnType<typeof setInterval> | null = null;

const scroll = useChatScroller(scroller, props);
const { held: earlierTurns, headKey, loadingEarlier, atStart } = scroll;

/** Replace the newest page, when it changed. What the page dropped is kept above it for a reader
 *  who has walked back (chatEarlier.ts). */
async function showTurns(next: TranscriptTurn[], older: string | null, read: number): Promise<void> {
  const body = JSON.stringify(next);
  if (body === lastBody) return;
  const first = lastBody === "";
  lastBody = body;
  const stick = first || scroll.nearBottom();
  scroll.newest(turns.value, next, older, stick);
  turns.value = next;
  shownRows = withShown(first ? new Map() : shownRows, next);
  pending.value = stillPending(pending.value, next, read);
  if (stick) await scroll.toBottom();
  if (first) void scroll.fill();
}

/** Re-read the newest page and replace what is shown only when it CHANGED, so an idle poll neither
 *  re-renders the conversation nor moves a reader who scrolled up. */
async function refresh(): Promise<void> {
  const sessionId = props.sessionId;
  if (!sessionId) return;
  const my = generation;
  readSeq += 1;
  const seq = readSeq;
  const statusEpochAtStart = statusEpoch;
  const params = new URLSearchParams({ session: sessionId });
  if (props.cwd) params.set("cwd", props.cwd);
  try {
    const res = await fetchWithTimeout(transcriptPath(props.host, "view", params));
    if (!res.ok) throw new Error(String(res.status));
    const page = readPage(await jsonBody(res));
    if (my !== generation || seq < appliedSeq) return;
    if (page === null) throw new Error("unreadable page");
    appliedSeq = seq;
    failed.value = false;
    loaded.value = true;
    transcriptStatus.value = page.status;
    await showTurns(page.turns, page.older, seq);
    // Only a readable conversation has been shown, and only a read that started after the status
    // last MOVED can be said to hold what that status is about. Counted, not compared: done, then
    // working, then done again is the same word for a different turn.
    if (page.status === "ok" && statusEpochAtStart === statusEpoch && my === generation) emit("displayed");
  } catch {
    if (my === generation && seq >= appliedSeq) failed.value = true;
  }
}

/** The AskUserQuestion dialog the session is blocked on, when the host can describe one.
 *
 *  ONE lookup at a time, and a result is judged by whether what was being asked could have changed
 *  while it was out — not by whether a newer lookup has started. The poll starts one every 1.5 s and
 *  a lookup may take five: numbering the requests and keeping only the newest meant that on a slow
 *  connection every answer had been superseded before it arrived, and the buttons never appeared. */
/** Nothing is being asked: forget everything known about a dialog. */
function forgetDialog(): void {
  questionEpoch += 1;
  question.value = null;
  questionKnown.value = false;
  answeredToolUseId = null;
  idleNudge.value = false;
  resumed.value = false;
  sentInNudge.value = false;
}

/** What a lookup said, applied. */
function applyLookup(lookup: Extract<OpenQuestionLookup, { ok: true }>): void {
  questionKnown.value = true;
  entryChecked.value = true;
  const noDialog = lookup.question === null && lookup.dialogPending === false;
  // Only the host's word makes it the nudge, or a startup screen it has stopped reporting: nothing runs after either.
  idleNudge.value = (startupPassed(props.sessionId, lookup) || lookup.idleNudge === true) && noDialog;
  resumed.value = noDialog && lookup.idleNudge === false;
  // The dialog found on entry is gone (answered in the terminal): only the status speaks now.
  if (idleNudge.value && props.status !== "blocked") hiddenDialog.value = false;
  // Stuck on something after all: no longer a turn to follow, but a dialog to answer.
  if (!idleNudge.value) sentInNudge.value = false;
  if (lookup.question && lookup.question.toolUseId === answeredToolUseId) {
    // Still the one already answered. Keep waiting for it to close rather than offering it again,
    // and keep the terminal-only notice back for as long as the host says it is open.
    question.value = null;
    setAnswered(true);
    return;
  }
  answeredToolUseId = null;
  // A failure belongs to the dialog it happened on. A different one arriving starts clean, or its
  // controls would stay disabled by an explanation about the question before it.
  if (lookup.question?.toolUseId !== question.value?.toolUseId) answerFailure.value = null;
  if (lookup.question) setAnswered(false);
  question.value = lookup.question;
}

async function refreshQuestion(): Promise<void> {
  const sessionId = props.sessionId;
  if (!sessionId || !isBlocked()) return forgetDialog();
  // Not while an answer is on its way either: the dialog is still open for those few keystrokes,
  // and a lookup would put its buttons back to be pressed a second time.
  if (lookingUp || answering.value) return;
  lookingUp = true;
  const my = generation;
  const epoch = questionEpoch;
  const lookup = await lookUpOpenQuestion(props.host ? remoteSessionKey(props.host, sessionId) : sessionId, CHAT_SURFACE).finally(() => {
    lookingUp = false;
  });
  if (my !== generation || epoch !== questionEpoch) {
    // What it answered about is gone. If something is being asked NOW, ask about that rather than
    // waiting for the next poll: the call that would have was turned away while this one was out.
    if (isBlocked()) void refreshQuestion();
    return;
  }
  // A failed lookup keeps what is shown: it has said nothing about whether a dialog is open.
  if (lookup.ok) applyLookup(lookup);
}

/** Ask the host once, on coming up, whether a dialog is open — whatever the status says. Retried
 *  from the poll until it answers: a lookup that failed has said nothing, and nothing is sent on that. */
let checkingEntry = false;
async function checkOnEntry(): Promise<void> {
  const sessionId = props.sessionId;
  // A session already reading blocked is asked by the question lookup, which answers the same thing.
  if (!sessionId || checkingEntry || isBlocked()) return;
  checkingEntry = true;
  const my = generation;
  const lookup = await lookUpOpenQuestion(props.host ? remoteSessionKey(props.host, sessionId) : sessionId, CHAT_SURFACE).finally(() => {
    checkingEntry = false;
  });
  if (my !== generation || !lookup.ok) return;
  if (props.status !== "blocked" && (lookup.question !== null || lookup.dialogPending === true)) {
    hiddenDialog.value = true;
    void refreshQuestion();
  }
  entryChecked.value = true;
}

function tick(): void {
  // An idle nudge is not followed: nothing is running and nothing is asked. A turn or a dialog
  // after it moves the status, which is what starts the reads again — except for a turn started
  // from here during the nudge, which is followed until the status moves (`sentInNudge`).
  if (!entryChecked.value) void checkOnEntry();
  const nudged = isBlocked() && idleNudge.value;
  const blocked = isBlocked() && (!idleNudge.value || sentInNudge.value);
  const following = props.status === "working" || blocked || readsOwed > 0;
  if (!following) return;
  if (readsOwed > 0) readsOwed -= 1;
  void refresh();
  if (blocked || (nudged && sentInNudge.value)) void refreshQuestion();
}

watch(
  () => props.sessionId,
  (_now, before) => {
    // On mount there is no session being left, and `stoppedAt` is the cell's memory of this one.
    if (before !== undefined) stoppedAt.value = null;
    generation += 1;
    questionEpoch += 1;
    lastBody = "";
    scroll.reset();
    turns.value = [];
    loaded.value = false;
    transcriptStatus.value = null;
    appliedSeq = readSeq;
    failed.value = false;
    pending.value = [];
    question.value = null;
    answerFailure.value = null;
    answering.value = false;
    setAnswered(false);
    questionKnown.value = false;
    answeredToolUseId = null;
    idleNudge.value = false;
    resumed.value = false;
    sentInNudge.value = false;
    entryChecked.value = false;
    hiddenDialog.value = false;
    sendProblem.value = null;
    stopFailed.value = false;
    openTools.value = new Set();
    void refresh();
    void refreshQuestion();
    void checkOnEntry();
  },
  { immediate: true },
);

// Every change of turn is a moment the transcript has just been written: the end of a turn most of
// all, which is the read that brings the final answer in.
watch(
  () => props.status,
  (now, before) => {
    statusEpoch += 1;
    if (turnEnded(before, now)) pending.value = [];
    sentInNudge.value = false;
    hiddenDialog.value = false;
    answerFailure.value = null;
    stoppedAt.value = null;
    stopFailed.value = false;
    setAnswered(false);
    readsOwed = Math.max(readsOwed, 2);
    void refresh();
    void refreshQuestion();
  },
);

// The terminal under this view is still mounted, and several things focus it by name: the grid when
// it comes back into view, the zoom, a reconnect. Typing would then go to a terminal nobody can see.
// Rather than teach each of those paths about the chat, the focus is caught where it lands — on
// xterm's own input — and brought to the message box.
const XTERM_INPUT = "xterm-helper-textarea";
function takeFromTerminal(target: EventTarget | null): void {
  if (!(target instanceof HTMLElement) || !target.classList.contains(XTERM_INPUT)) return;
  if (props.peek || root.value?.contains(target)) return;
  input.value?.focus();
}
const onFocusIn = (event: FocusEvent): void => takeFromTerminal(event.target);
let cell: HTMLElement | null = null;

watch(
  () => props.attended,
  (now) => {
    if (now) void refresh();
  },
);

onMounted(() => {
  timer = setInterval(tick, FOLLOW_MS);
  cell = root.value?.parentElement ?? null;
  cell?.addEventListener("focusin", onFocusIn);
  if (props.focusOnMount) input.value?.focus();
  // The terminal mounts first, and a new session's long before there is a chat to show: it can have the keyboard already.
  else if (cell?.contains(document.activeElement)) takeFromTerminal(document.activeElement);
});
onBeforeUnmount(() => {
  if (timer !== null) clearInterval(timer);
  if (answeredTimer !== null) clearTimeout(answeredTimer);
  cell?.removeEventListener("focusin", onFocusIn);
});

/** A send is out. One at a time: the host types them in order, and a second press of Enter while
 *  the first is on its way would send the same draft again. */
const sending = ref(false);

async function submit(): Promise<void> {
  const text = typedOnly(draft.value).trim();
  if (!text || !canSend.value || sending.value) return;
  const my = generation;
  sending.value = true;
  sendProblem.value = null;
  const outcome = await props.send(text).finally(() => {
    sending.value = false;
  });
  if (my !== generation) return;
  if (outcome === "typed") {
    sendProblem.value = outcome;
    if (typedOnly(draft.value).trim() === text) draft.value = "";
    if (props.status !== "blocked") hiddenDialog.value = true;
    void refreshQuestion();
    return;
  }
  if (outcome === "dialog") {
    // The host found a dialog the status had not shown: blocked from now, and nothing was typed.
    // The draft stays, for when the dialog has been answered.
    if (props.status !== "blocked") hiddenDialog.value = true;
    void refreshQuestion();
    return;
  }
  if (outcome === "failed" || outcome === "lost") {
    sendProblem.value = outcome;
    return;
  }
  stoppedAt.value = null;
  if (idleNudge.value) sentInNudge.value = true;
  pending.value = withSent(pending.value, text, turns.value, readSeq, lastBody === "" ? undefined : shownRows);
  // Only what was sent: the box stays editable while the send is out, and what was typed since is
  // the next message.
  if (typedOnly(draft.value).trim() === text) draft.value = "";
  readsOwed = READS_AFTER_SEND;
  void scroll.toBottom();
}

// Enter sends; the Enter that confirms an IME conversion does not. The shared handler rather than a
// check of `isComposing`: Safari ends the composition BEFORE that Enter's keydown, so by then the
// flag is already false and the half-written word would be sent (useImeAwareEnter.ts).
const ime = useImeAwareEnter(() => void submit());

/** One Stop at a time, and no send while it is out: the host queues a send behind Stop only once
 *  Stop has reached it. */
async function stop(): Promise<void> {
  if (settling.value) return;
  const my = generation;
  const pressedAt = Date.now();
  settling.value = true;
  const reached = await props.interrupt().finally(() => {
    settling.value = false;
  });
  if (my !== generation) return;
  stopFailed.value = !reached;
  if (!reached) return;
  stoppedAt.value = pressedAt;
  pending.value = [];
  readsOwed = READS_AFTER_SEND;
}

// An answer's result is only about the dialog it was sent to. By the time it comes back the view
// may be on another session, or the session may have moved on — and a failure that put the buttons
// back then would offer a question that is no longer being asked. Sending one also retires any
// lookup still in flight, which was started before this dialog was answered.
//
// "Still asking" means still asking THIS: the epoch is taken after the bump, and it moves again
// when the session stops waiting. A session that went on to block on a second question is blocked,
// and on the same generation, and is not asking the first one.
const stillAsking = (my: number, epoch: number): boolean => my === generation && epoch === questionEpoch && isBlocked();

// One answer at a time. A second press while the first is out would be refused by the host as
// `closed` — and, having moved the epoch, would make this view discard the FIRST one's result,
// including a `partial` that has to be finished in the terminal.
async function answer(picks: number[][]): Promise<void> {
  const event = question.value;
  if (!event || answering.value) return;
  const my = generation;
  questionEpoch += 1;
  const epoch = questionEpoch;
  question.value = null; // before the keys go out: no second sequence into a closing dialog
  answering.value = true;
  try {
    const failure = await postAnswer(event.sessionId, event.toolUseId, picks, CHAT_SURFACE);
    if (!stillAsking(my, epoch)) return;
    if (!failure || failure === "closed") {
      answeredToolUseId = event.toolUseId;
      return setAnswered(true);
    }
    answerFailure.value = failure;
    question.value = event;
  } finally {
    if (my === generation) answering.value = false;
  }
}

async function say(text: string): Promise<void> {
  const event = question.value;
  if (!event || answering.value) return;
  const my = generation;
  questionEpoch += 1;
  const epoch = questionEpoch;
  answering.value = true;
  try {
    const failure = await postWords(event.sessionId, event.toolUseId, text, CHAT_SURFACE);
    if (!stillAsking(my, epoch)) return;
    if (failure) {
      answerFailure.value = failure;
      return;
    }
    question.value = null;
    answeredToolUseId = event.toolUseId;
    setAnswered(true);
  } finally {
    if (my === generation) answering.value = false;
  }
}

// An interruption stands alone, so "Stopped" never takes the place of what was said beside it.
const blocksOf = (rows: readonly TranscriptRow[]): TranscriptBlock[] => groupTurnRows(rows, isInterruption);
/** By identity, not position: an opened tool block stays open on ITS turn when the page drops an older one. */
const keyed = computed(() => keyedTurns([...earlierTurns.value, ...turns.value]));
/** When the conversation's first turn began, for whoever fills the `start` slot; null when nothing
 *  has been said. A conversation whose agent reports no time is not offered the slot: what came
 *  before it cannot be told from what came after. */
const startedAt = computed(() => startedAtOf(keyed.value[0]?.turn));
const startOffered = computed(() => loaded.value && atStart.value && !unreadableKey.value && (keyed.value.length === 0 || startedAt.value !== null));
function toggleTools(key: string): void {
  const next = new Set(openTools.value);
  if (!next.delete(key)) next.add(key);
  openTools.value = next;
}

// A turn the user interrupted ends with no hook: nothing tells the host it is over, so `status`
// stays "working" until the next prompt. Two things say otherwise, and either is enough.
//
// The Stop button itself: pressed here, it is this view that ended the turn. The transcript cannot
// be relied on for that — measured on a live session, a turn interrupted before the agent wrote
// anything leaves NO record at all. So the press is remembered until the next send or the next change
// of status.
//
// The transcript, for an interruption made somewhere else (Escape in the terminal): when the record
// does exist and is the newest thing in the conversation. The host marks it, from what wrote the
// record; a message a person typed in the same words stays a message.
const isInterruption = (row: TranscriptRow | undefined): boolean => row?.interruption === true;
/** The newest turn began after Stop was pressed: it is not the turn that was stopped. */
const turnSinceStop = computed(() => {
  const pressed = stoppedAt.value;
  const began = Date.parse(turns.value.at(-1)?.at ?? "");
  return pressed !== null && Number.isFinite(began) && began > pressed;
});
watch(turnSinceStop, (newer) => {
  if (newer) stoppedAt.value = null; // forgotten, not merely overridden: the cell keeps this value
});
const stopped = computed(() => stoppedAt.value !== null && !turnSinceStop.value);
const interrupted = computed(() => stopped.value || isInterruption(turns.value.at(-1)?.rows.at(-1)));
/** Whose turn it is as this view shows it. */
const shown = computed<AttentionStatus>(() => {
  if (props.status === "working" && interrupted.value) return "idle";
  if (isBlocked() && idleNudge.value) return sentInNudge.value ? "working" : "idle";
  if (isBlocked() && resumed.value) return "working";
  if (hiddenDialog.value) return "blocked";
  return props.status;
});
/** The interruption is a fact about the turn, not something the user said. */
const isInterruptionBlock = (block: TranscriptBlock): boolean => block.kind !== "assistant" && block.kind !== "tool" && block.rows.some(isInterruption);

const empty = computed(() => loaded.value && turns.value.length === 0 && pending.value.length === 0);
/** Blocked on something this view has no way to draw: the terminal is the only place to answer. */
const waitingOnNothingShown = computed(() => shown.value === "blocked" && question.value === null && !answering.value && !answered.value);
const blockedOnScreen = computed(() => waitingOnNothingShown.value && questionKnown.value);
const clearWindow = useChatPeekWindow(props, emit, { blockedOnScreen, loaded, transcriptStatus, turns, input, scroller });
/** Blocked, and the lookup that will say on what has not answered yet. */
const checkingQuestion = computed(() => waitingOnNothingShown.value && !questionKnown.value);
/** Whether a message may be typed into the session now. Not while it is waiting on a dialog, of any
 *  kind: what is typed then lands IN the dialog — an Enter picks whatever option is highlighted —
 *  while this view clears the box and shows it as sent. A question is answered with its buttons;
 *  anything else is answered in the terminal. */
const canSend = computed(() => entryChecked.value && shown.value !== "blocked" && !answering.value && !settling.value && !sending.value);

/** Why there is no conversation to show, when the reason is not simply that nothing was said. */
// The transcript pane's own sentences for these, so one condition is explained one way in both.
const UNREADABLE_KEY: Partial<Record<TranscriptView["status"], string>> = {
  "too-large": "transcriptPane.empty.tooLarge",
  "not-supported": "transcriptPane.empty.notSupported",
  cleared: "transcriptPane.empty.cleared",
};
const unreadableKey = computed(() => (turns.value.length === 0 && transcriptStatus.value ? (UNREADABLE_KEY[transcriptStatus.value] ?? null) : null));
/** Nothing will ever appear here for this session, so the terminal is the only view of it. */
const terminalOnly = computed(() => transcriptStatus.value === "too-large" || transcriptStatus.value === "not-supported");
</script>

<template>
  <section ref="root" data-testid="chat-view" class="flex min-h-0 flex-col bg-deep font-sans text-fg">
    <div class="flex flex-none items-center gap-2 border-b border-border bg-panel px-3 py-1.5 text-[12px]">
      <span class="material-symbols-outlined text-[16px] text-dim" aria-hidden="true">chat</span>
      <span class="font-semibold">{{ t("chatView.title") }}</span>
      <span v-if="shown === 'working'" data-testid="chat-working" class="text-dim">{{ t("chatView.working") }}</span>
      <span v-else-if="shown === 'blocked'" class="text-dim">{{ t("chatView.waiting") }}</span>
      <span class="flex-auto" />
      <button
        type="button"
        data-testid="chat-terminal-btn"
        class="flex cursor-pointer items-center gap-1 rounded border border-border bg-transparent px-2 py-0.5 text-[12px] text-dim hover:text-fg"
        :data-tip="t('chatView.terminalTip')"
        @click="emit('terminal')"
      >
        <span class="material-symbols-outlined text-[16px]" aria-hidden="true">terminal</span>
        <span>{{ t("chatView.terminal") }}</span>
      </button>
    </div>

    <div
      ref="scroller"
      data-testid="chat-scroll"
      class="min-h-0 flex-1 overflow-y-auto px-4 py-3 text-[13px]"
      :style="clearWindow > 0 ? { paddingTop: `${clearWindow}px` } : undefined"
      @scroll.passive="scroll.onScroll"
    >
      <p v-if="failed && !loaded" class="py-6 text-center text-[12px] text-dim">{{ t("chatView.readFailed") }}</p>
      <div v-else-if="unreadableKey" data-testid="chat-unreadable" class="py-6 text-center text-[12px] text-dim">
        <p class="m-0">{{ t(unreadableKey) }}</p>
        <button
          v-if="terminalOnly"
          type="button"
          data-testid="chat-unreadable-terminal-btn"
          class="mt-2 cursor-pointer rounded border border-border bg-transparent px-2 py-1 text-[12px] font-medium text-fg hover:bg-hover"
          @click="emit('terminal')"
        >
          {{ t("chatView.openTerminal") }}
        </button>
      </div>
      <p v-else-if="empty" data-testid="chat-empty" class="py-6 text-center text-[12px] text-dim">{{ t("chatView.empty") }}</p>
      <!-- No height of its own: a line that came and went would move the reader it is for. -->
      <div v-if="loadingEarlier" class="pointer-events-none sticky top-0 z-[1] h-0">
        <span data-testid="chat-earlier-loading" class="mx-auto block w-fit rounded bg-panel px-2 py-0.5 text-[11px] text-dim">
          {{ t("transcriptPane.loadingOlder") }}
        </span>
      </div>
      <div class="mx-auto flex max-w-[820px] flex-col gap-3">
        <p v-if="headKey" data-testid="chat-head" class="m-0 text-center text-[11px] text-dim">{{ t(headKey) }}</p>
        <slot v-if="startOffered" name="start" :started-at="startedAt" :empty="empty" :focus-input="() => nextTick(() => input?.focus())" />
        <template v-for="{ key: turnKey, turn } in keyed" :key="turnKey">
          <template v-for="(block, blockIndex) in blocksOf(turn.rows)" :key="blockKey(turnKey, blockIndex)">
            <p v-if="isInterruptionBlock(block)" data-testid="chat-stopped" class="m-0 text-center text-[11px] text-dim">{{ t("chatView.stopped") }}</p>
            <div
              v-else-if="block.kind === 'user'"
              data-testid="chat-user"
              class="ml-auto flex max-w-[85%] flex-col gap-2 whitespace-pre-wrap break-words rounded-lg border border-accent/40 bg-subtle px-3 py-2 leading-[1.55] select-text"
            >
              <p v-for="(row, rowIndex) in block.rows" :key="rowIndex" class="m-0">{{ row.text }}</p>
            </div>
            <div v-else-if="block.kind === 'assistant'" data-testid="chat-assistant" class="min-w-0">
              <MarkdownProse v-for="(row, rowIndex) in block.rows" :key="rowIndex" :markdown="row.text" class="text-[13px] leading-[1.6]" />
            </div>
            <!-- An `unknown` block is deliberately not drawn, unlike in the conversation pane. Read
                 from live sessions, what arrives as one is Claude Code's own bookkeeping, and in
                 a chat it reads as everything being said twice. The conversation pane still shows them, for whoever is
                 looking for what could not be read. -->
            <div v-else-if="block.kind === 'tool'" class="min-w-0 text-[11px] text-dim">
              <button
                type="button"
                data-testid="chat-tool-toggle"
                class="flex w-full cursor-pointer items-center gap-1 border-0 bg-transparent p-0 text-left text-[11px] text-dim hover:text-fg"
                :aria-expanded="openTools.has(blockKey(turnKey, blockIndex))"
                @click="toggleTools(blockKey(turnKey, blockIndex))"
              >
                <span class="material-symbols-outlined text-[16px]" aria-hidden="true">{{
                  openTools.has(blockKey(turnKey, blockIndex)) ? "expand_more" : "chevron_right"
                }}</span>
                <span class="min-w-0 flex-1 truncate">{{ toolBlockLabel(block) }}</span>
              </button>
              <template v-if="openTools.has(blockKey(turnKey, blockIndex))">
                <pre
                  v-for="(row, rowIndex) in block.rows"
                  :key="rowIndex"
                  class="m-0 mt-1 overflow-x-auto whitespace-pre font-mono text-[11px] leading-[1.45]"
                  >{{ row.text }}</pre>
              </template>
            </div>
          </template>
        </template>
        <div
          v-for="(echo, echoIndex) in pending"
          :key="echoIndex"
          data-testid="chat-pending"
          class="ml-auto max-w-[85%] whitespace-pre-wrap break-words rounded-lg border border-border bg-subtle px-3 py-2 leading-[1.55] opacity-70"
        >
          {{ echo.text }}
        </div>
        <p v-if="shown === 'working'" class="m-0 flex items-center gap-1 text-[12px] text-dim">
          <span class="material-symbols-outlined animate-spin text-[16px]" aria-hidden="true">progress_activity</span>
          <span>{{ t("chatView.working") }}</span>
        </p>
      </div>
    </div>

    <div v-if="question" data-testid="chat-question" class="max-h-[50%] flex-none overflow-y-auto border-t border-border px-3 py-2">
      <QuestionPane embedded :event="question" :failure="answerFailure" @answer="answer" @say="say" />
    </div>
    <div
      v-else-if="checkingQuestion"
      data-testid="chat-checking"
      role="status"
      class="flex flex-none items-center gap-2 border-t border-border bg-panel px-3 py-2 text-[12px] text-dim"
    >
      <span class="material-symbols-outlined animate-spin text-[16px]" aria-hidden="true">progress_activity</span>
      <span class="min-w-0 flex-1">{{ t("chatView.checking") }}</span>
    </div>
    <div
      v-else-if="blockedOnScreen"
      data-testid="chat-blocked"
      role="status"
      class="flex flex-none items-center gap-2 border-t border-border bg-panel px-3 py-2 text-[12px]"
    >
      <span class="material-symbols-outlined text-[16px] text-dim" aria-hidden="true">pending_actions</span>
      <span v-if="peek" class="min-w-0 flex-1">{{ t("chatView.blockedPeek") }}</span>
      <span v-else class="min-w-0 flex-1">{{ t("chatView.blocked") }}</span>
      <button
        type="button"
        data-testid="chat-blocked-terminal-btn"
        class="cursor-pointer rounded border border-border bg-transparent px-2 py-1 text-[12px] font-medium text-fg hover:bg-hover"
        @click="emit('terminal')"
      >
        {{ t("chatView.openTerminal") }}
      </button>
    </div>

    <div class="flex-none border-t border-border bg-panel px-3 py-2">
      <div v-if="sendProblem === 'typed'" data-testid="chat-typed-not-sent" role="alert" class="mb-1 flex items-center gap-2 text-[12px] text-fg">
        <span class="min-w-0 flex-1">
          {{ t("chatView.typedNotSent") }}
        </span>
        <button
          type="button"
          data-testid="chat-typed-terminal-btn"
          class="flex-none cursor-pointer rounded border border-border bg-transparent px-2 py-1 text-[12px] font-medium text-fg hover:bg-hover"
          @click="emit('terminal')"
        >
          {{ t("chatView.openTerminal") }}
        </button>
      </div>
      <p v-else-if="sendProblem" :data-testid="`chat-send-${sendProblem}`" role="alert" class="m-0 mb-1 text-[12px] text-err-text">
        {{ t(sendProblem === "lost" ? "chatView.sendLost" : "chatView.sendFailed") }}
      </p>
      <p v-if="stopFailed && shown === 'working'" data-testid="chat-stop-failed" role="alert" class="m-0 mb-1 text-[12px] text-err-text">
        {{ t("chatView.stopFailed") }}
      </p>
      <p v-if="!entryChecked" data-testid="chat-entry-check" class="m-0 mb-1 text-[12px] text-dim">{{ t("chatView.entryCheck") }}</p>
      <p v-else-if="shown === 'blocked' || answering" data-testid="chat-send-paused" class="m-0 mb-1 text-[12px] text-dim">{{ t("chatView.paused") }}</p>
      <div class="mx-auto flex max-w-[820px] items-end gap-2">
        <textarea
          ref="input"
          v-model="draft"
          data-testid="chat-input"
          rows="2"
          class="min-h-[44px] flex-1 resize-y rounded border border-border bg-elevated px-2 py-1.5 font-sans text-[13px] text-fg"
          :placeholder="t('chatView.placeholder')"
          :aria-label="t('chatView.messageLabel')"
          @keydown="ime.onKeydown"
          @compositionstart="ime.onCompositionStart"
          @compositionend="ime.onCompositionEnd"
          @blur="ime.onBlur"
        />
        <button
          v-if="shown === 'working'"
          type="button"
          data-testid="chat-stop-btn"
          class="flex h-[44px] cursor-pointer items-center gap-1 rounded border border-border bg-transparent px-3 text-[13px] text-fg hover:bg-hover"
          :data-tip="t('chatView.stopTip')"
          @click="() => void stop()"
        >
          <span class="material-symbols-outlined text-[18px]" aria-hidden="true">stop_circle</span>
          <span>{{ t("chatView.stop") }}</span>
        </button>
        <button
          type="button"
          data-testid="chat-send-btn"
          class="flex h-[44px] cursor-pointer items-center gap-1 rounded border border-border bg-elevated px-3 text-[13px] font-medium text-fg hover:bg-hover disabled:cursor-not-allowed disabled:text-dim"
          :disabled="!canSend || draft.trim().length === 0"
          @click="() => void submit()"
        >
          <span class="material-symbols-outlined text-[18px]" aria-hidden="true">send</span>
          <span>{{ t("chatView.send") }}</span>
        </button>
      </div>
    </div>
  </section>
</template>
