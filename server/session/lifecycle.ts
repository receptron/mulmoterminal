// When a session dies, and who is told about its state.
//
// The last stateful thing index.ts owned. The DECISIONS inside were extracted and tested
// earlier (#548): reapDecisionFor picks the grace window, shouldForgetActivity decides what
// survives a teardown, nextActivity folds a flag change. What was left is the part that holds
// timers and calls them in the right order — which is exactly the part that could not be
// reached without booting the server.
//
// Three things arrive as deps rather than imports, for the same reason each did in index.ts:
//
//   publish — pub/sub only exists once the HTTP server does, and this is built before it.
//   forgetTitle — the title manager needs publishActivity, and reap needs forgetTitle. The
//     cycle is real; binding it late is how index.ts already broke it.
//   sessionActivityPublisher — the phone mirror, which needs Firestore credentials.
//
// Everything else is the shared session registry, which is imported directly.
import { dropDialogs } from "./activity/dialog-record.js";
import {
  activity,
  lastHookEvent,
  permissionAsks,
  promptCounts,
  promptCountWhenHostTyped,
  aiTitles,
  antigravityConfirmedConversations,
  antigravityUncheckedSurvivors,
  claudeSessionIds,
  hiddenSessions,
  knownSessions,
  lastPrompts,
  lastResponses,
  lastTitleAttemptMs,
  claimActivityOwnership,
  lastTitledUserTurns,
  launchChoices,
  persistActivityState,
  ptys,
  sessionMemos,
  titleInFlight,
  isFailedWorker,
  isQuietSession,
  isPinnedSession,
} from "./registry.js";
import { transcriptIdOf } from "./transcript/cleared-transcripts.js";
import { forgetEntitledToolGroups } from "./bridge-session.js";
import { forgetCursorBadges } from "../agents/cursor/cursor-usage.js";
import { parseWaitGraceMs, reapDecisionFor, reapTimerDelay, shouldForgetActivity, type ReapDecision } from "./reaping/reap-policy.js";
import { noteTurnHeard } from "./activity/restored-working.js";
import { sessionRow, shouldRefreshReply, type SessionRow } from "./activity/activity-transition.js";
import { ENDED_WHILE_DOWN_EVENT } from "../../common/endedWhileDown.js";
import { endLeftovers } from "./activity/turn-leftovers.js";
import { backgroundEffect, dialogEffect, flagEffect, type ActivityFlag, type FlagEffect } from "./activity/activity-flag.js";
import type { WorkPhase } from "./activity/workPhase.js";
import { forgetHistoryMemo, readLatestResponse } from "./session-reads.js";
import { cleanupSessionSettings } from "./session-settings.js";
import { cleanupSessionDrops } from "./session-drops.js";
import { runCompletionHook } from "./activity/completion-hooks.js";
import { messageOf } from "../errors.js";
import { tmuxKill } from "../infra/process/tmux.js";
import { forgetAnsweredQuestion } from "./answerQuestion.js";
import { forgetAgentStartup } from "./agent-startup.js";
import { noteBox } from "./left-in-box.js";
import { noteJustEnded } from "./just-ended.js";
import { forgetUserInputClock, stopWatchingOtherWrites } from "./write-to-session.js";
import { stopWatchesFor } from "./shared-app-watches.js";
import { isKeptForWork } from "./kept-for-work.js";
import { noteClientLost } from "./agents-at-work.js";
import { noteEnding } from "./pty/ending-ptys.js";
import { killPty } from "./pty/pty-kill.js";
import { holdsWidth } from "./pty/held-width.js";
import type { OpenDialog } from "./activity/open-dialogs.js";
import type { PtyEntry } from "./types.js";

// The channel every session row is published on.
export const SESSIONS_CHANNEL = "sessions";

export interface SessionLifecycleDeps {
  /** Fan a row out to subscribers; a no-op before pub/sub exists. */
  publish: (channel: string, data: unknown) => void;
  /** Drop a session's AI title so the next turn regenerates it. */
  forgetTitle: (id: string) => void;
  /** Mirror of the session's status for the phone's viewer. */
  sessionActivityPublisher: {
    publish: (id: string, state: { working: boolean; waiting: boolean; event: string | null; workPhase: WorkPhase | null; background: number }) => void;
    forget: (id: string) => void;
  };
  /** The live turn's planning-vs-implementing phase, or null when nothing has been observed (#727). */
  workPhaseOf: (id: string) => WorkPhase | null;
  /** Drop that tracking when the session is torn down. */
  forgetWorkPhase: (id: string) => void;
  /** Free the tmux window/client size bookkeeping. Unlike a socket close — which a reattach
   *  undoes — a reap means this id will never be nudged again (#957). */
  forgetTerminalSize: (id: string) => void;
  /** Free the copy-mode bookkeeping (#2207), for the same reason. */
  forgetPaneMode: (id: string) => void;
  /** A new width stopped being held (`holdsWidth` went from true to false): the turn ended, or a dialog opened. */
  onWidthHoldEnded?: (id: string) => void;
}

// Timers live per process, not per factory call — there is one server.
const reapTimers = new Map<string, ReturnType<typeof setTimeout>>();

function refreshLastResponse(id: string, transcriptId: string, cwd: string): void {
  const text = readLatestResponse(transcriptId, cwd);
  if (text) lastResponses.set(id, text); // a failed read leaves any prior value
}

// On disconnect we don't kill an idle session immediately — a page reload is a
// brief disconnect, and reaping then would throw away a perfectly good live
// terminal (and its scrollback). Instead we keep the pty for a grace window; a
// reattach within it cancels the reap, so a reload just re-attaches to the same
// running terminal. Only after the window with no reattach do we reap.
const REAP_GRACE_MS = 30_000;
// A detached session that still needs the user — mid-turn output the user hasn't
// seen, or blocked on a permission/question prompt (the `waiting` flag) — is an
// unfinished task: reaping it loses work. So it gets a much longer grace than an
// idle one, long enough that you can switch away, do other things, and come back
// to answer it. Override with WAIT_REAP_GRACE_MS=0 to never auto-close these.
const WAIT_REAP_GRACE_DEFAULT_MS = 30 * 60_000;
const WAIT_REAP_GRACE_MS = parseWaitGraceMs(process.env.WAIT_REAP_GRACE_MS, WAIT_REAP_GRACE_DEFAULT_MS, (raw) =>
  console.warn(`[pty] ignoring non-numeric WAIT_REAP_GRACE_MS=${JSON.stringify(raw)}; using default ${WAIT_REAP_GRACE_DEFAULT_MS}ms`),
);

function cancelReap(id: string) {
  const t = reapTimers.get(id);
  if (t) {
    clearTimeout(t);
    reapTimers.delete(id);
  }
}

const reapDecisionNow = (id: string): ReapDecision => reapDecisionFor(activity.get(id), { idleMs: REAP_GRACE_MS, waitingMs: WAIT_REAP_GRACE_MS });

function scheduleReap(deps: SessionLifecycleDeps, id: string, delayMs: number = REAP_GRACE_MS) {
  // null => never auto-reap; the session stays until reattached or explicitly
  // terminated (see reapTimerDelay for why a bad value must not reach setTimeout).
  const delay = reapTimerDelay(delayMs);
  if (delay === null) return;
  if (reapTimers.has(id)) return;
  reapTimers.set(
    id,
    setTimeout(() => {
      reapTimers.delete(id);
      const entry = ptys.get(id);
      if (!entry || entry.ws) return;
      // Nothing reports that kept work is over, nor that a subagent's dialog closed over running tasks: asked again then.
      if (isKeptForWork(id) || reapDecisionNow(id).kind === "keep") armReapForDetached(deps, id);
      else reap(deps, id); // still detached after the grace window
    }, delay),
  );
}

// Decide whether/when to reap a detached session based on its activity. A session
// that's actively thinking (`working`) is never reaped — that's "clearly working,
// don't close it". One that needs the user (`waiting`) gets the long grace. A
// genuinely idle session (finished AND already viewed, so neither flag) gets the
// short grace — that's the "auto-close inactive ones" behaviour. The ordering rule
// lives in reapDecisionFor (pure/tested).
function armReapForDetached(deps: SessionLifecycleDeps, id: string) {
  const entry = ptys.get(id);
  if (!entry || entry.ws) return; // still attached: nothing to reap
  // A running bot job (registry.ts pinSession): its shell has no activity to report, so the rule
  // below would read it as idle and reap it mid-run.
  if (isPinnedSession(id)) {
    console.log(`[pty] keeping pinned session ${id} alive (detached)`);
    return;
  }
  // Recompute from scratch: state may have escalated (idle -> waiting) since the
  // last arm, and a stale short timer must not survive to reap a session that now
  // needs the user. cancelReap clears it so scheduleReap re-arms with the right grace.
  cancelReap(id);
  const decision = reapDecisionNow(id);
  if (decision.kind === "keep") {
    console.log(`[pty] keeping session ${id} alive (detached)`);
    return;
  }
  scheduleReap(deps, id, decision.delayMs);
}

function noteTmuxKill(id: string, entry: PtyEntry, kill: ReturnType<typeof tmuxKill>): void {
  if (kill === "ended") noteBox(id, false);
  // It may work on where it was, and its hooks count. tmux is not asked here, for it may not answer: the next look at the
  // sessions tells.
  if (kill === "unknown") noteClientLost(id, entry);
  else noteJustEnded(id);
}

/** Whether what ran under it was told to end, and took it: false when it had no terminal here, or tmux did not end it. */
function reap(deps: SessionLifecycleDeps, id: string): boolean {
  cancelReap(id);
  endLeftovers(id); // also of one that has no terminal here
  const entry = ptys.get(id);
  if (!entry) return false; // already reaped
  ptys.delete(id);
  // An unpersisted new session vanishes with its pty; a persisted one stays
  // visible via its on-disk record.
  knownSessions.delete(id);
  launchChoices.delete(id); // the picked backend dies with the session that used it
  // The GUI tools a muse session was entitled to die with it too: the record exists for a bridge
  // that is a child of this pty, and there is no bridge left to ask.
  forgetEntitledToolGroups(id);
  forgetCursorBadges(id);
  // Not the persisted mapping: a cold reconnect resumes from that. Only the live session's lock.
  antigravityConfirmedConversations.delete(id);
  antigravityUncheckedSurvivors.delete(id);
  // And what we remembered about answering its questions (#1685): the claim that stops a duplicate
  // answer is scoped to the session, so it ends with it.
  forgetAnsweredQuestion(id);
  stopWatchingOtherWrites(id);
  forgetUserInputClock(id);
  // Shared-app watches are the session's, and only the session's (#1843 follow-up). Each holds live
  // Firestore listeners billed for as long as they are attached, and there is nothing left to type
  // a change into — so they are detached here rather than left to a reconnect that will not come.
  stopWatchesFor(id);
  // NOT customAgentSessions: the transcript outlives the pty, and a resume ignores the picker, so
  // dropping the mapping here would silently continue that conversation on plain claude (a
  // different model). Persisted for the same reason — see custom-agent-log.ts.
  lastPrompts.delete(id); // don't leak prompt text for torn-down sessions
  lastResponses.delete(id); // ditto, and keep this map from growing across closed sessions
  // Claude's own id is only true of the claude that was running: a `--resume` on this id starts a
  // process that reissues it, and a kept mapping would read the NEXT conversation's prompts under
  // the last one's id.
  claudeSessionIds.delete(id);
  // The resumed prompt-history scan is only true of the ids and the floor it was taken under, both
  // of which die with the session (#1750).
  forgetHistoryMemo(id);
  // Not the cleared mark: the next spawn on this id reads it to resume the successor, so the frozen
  // file is never appended to again (#3325). Boot prunes marks whose transcripts are gone.
  deps.forgetTitle(id);
  deps.sessionActivityPublisher.forget(id); // drop the phone's copy so its picker has no ghosts
  deps.forgetWorkPhase(id); // the live turn dies with the session
  deps.forgetTerminalSize(id);
  deps.forgetPaneMode(id);
  titleInFlight.delete(id);
  lastHookEvent.delete(id);
  noteTurnHeard(id);
  permissionAsks.delete(id);
  dropDialogs(id);
  forgetAgentStartup(id);
  promptCounts.delete(id);
  promptCountWhenHostTyped.delete(id);
  lastTitledUserTurns.delete(id);
  lastTitleAttemptMs.delete(id);
  if (shouldForgetActivity(activity.get(id))) {
    activity.delete(id);
    hiddenSessions.delete(id); // the hidden flag rides with the record — see shouldForgetActivity
  }
  let wasEnded = true;
  if (entry.tmux) {
    try {
      entry.term.kill();
    } catch {
      // already gone
    }
    // Killing the pty only DETACHES a tmux client — end the tmux session too so an
    // explicit close / idle reap actually stops the program (no orphan within a live
    // server). A server crash never runs this, so sessions survive that (the point).
    // One that may have survived still has its input box, and the text in it.
    const kill = tmuxKill(id);
    wasEnded = kill === "ended";
    noteTmuxKill(id, entry, kill);
  } else {
    // The pty runs the program itself, and `ptys` no longer holds it — a program that ignored
    // SIGHUP would run on untracked, so it gets SIGKILL after a grace (#2401).
    noteEnding(id, entry);
    killPty(entry.term, { label: `session ${id}` });
    noteBox(id, false);
    noteJustEnded(id);
  }
  // A provider session's settings file holds its token — drop it with the session (#579).
  cleanupSessionSettings(id);
  // Files dropped into this session were copied to tmp for it alone; nothing else refers to them.
  cleanupSessionDrops(id);
  // The session is gone, so this is its last chance to report an outcome (#1070). Failure is
  // the right answer HERE because the hook is one-shot and a finished turn already claimed it
  // on the way past: reaching teardown with the hook still unfired means no Stop ever came —
  // a worker blocked on a dialog nobody can answer, or one that died before its first turn.
  //
  // BEFORE the announcement below, so that announcement can carry the outcome. The recorder this
  // fires is synchronous (it sets a flag), so the mark is in place by the time it is read — a
  // contract pinned in test/server/routes/worker-failure-wiring.spec.ts rather than left implied.
  void runCompletionHook(id, { didError: true }, "teardown").catch((err) => console.error(`[completion-hook] ${messageOf(err)}`));
  // ONE message, not two. `event` stays "closed" because that is what every consumer of this
  // channel keys on to drop a reaped session (sessionActivity.ts); the outcome rides along as a
  // field. Publishing a second "worker-failed" message instead let the generic teardown
  // notification race ahead of the specific one, and beeped twice for one event (Codex, #1188).
  deps.publish(SESSIONS_CHANNEL, { id, working: false, event: "closed", failed: isFailedWorker(id) });
  return wasEnded;
}

// Publish a session's current activity (working + waiting) to subscribers.
function publishActivity(deps: SessionLifecycleDeps, id: string) {
  const a = activity.get(id);
  // `cwd` rides along so the attention-sound player can pick up that directory's custom
  // sound (<cwd>/.mulmoterminal.json). Null for a session with no live PTY.
  const entry = ptys.get(id);
  const cwd = entry?.cwd ?? null;
  const transcriptId = transcriptIdOf(id);
  if (shouldRefreshReply(a, cwd, transcriptId === null, entry?.agent) && transcriptId !== null) refreshLastResponse(id, transcriptId, cwd);
  const row = sessionRow(
    id,
    a,
    cwd,
    {
      lastPrompt: lastPrompts.get(id),
      aiTitle: aiTitles.get(id),
      lastResponse: lastResponses.get(id),
      memo: sessionMemos.get(id),
    },
    isQuietSession(id),
  );
  deps.sessionActivityPublisher.publish(id, {
    working: row.working,
    waiting: row.waiting,
    event: row.event,
    workPhase: deps.workPhaseOf(id),
    background: row.background,
  });
  deps.publish(SESSIONS_CHANNEL, withoutUnknownPrompt(row, id));
}

// A correction comes from the agent's own record before any hook: the prompt is not known here yet, and a null would take
// from a cell the one it has read from the transcript.
const withoutUnknownPrompt = (row: SessionRow, id: string): Omit<SessionRow, "lastPrompt"> & { lastPrompt: string | null | undefined } =>
  row.event === ENDED_WHILE_DOWN_EVENT && !lastPrompts.has(id) ? { ...row, lastPrompt: undefined } : row;

// Set a session's working (thinking, UserPromptSubmit→Stop) or waiting (needs the user)
// flag, publish the change, persist it, and re-arm the reap on the edge that calls for it.
// A no-op when the flag's value did not actually move — flagEffect returns null and every
// hook calls through here, so an unchanged publish would flood the socket.
function setFlag(deps: SessionLifecycleDeps, id: string, flag: ActivityFlag, value: boolean, event?: string) {
  const effect = flagEffect(activity.get(id), flag, value, event, Date.now());
  if (flag === "working" && effect.next) noteTurnHeard(id);
  applyFlagEffect(deps, id, effect);
}

// Called from inside the activity update, which still has to publish and persist: a pty that exits
// as the turn ends must not take that with it, as a resize frame's failure is dropped too.
function noteWidthHoldEnded(deps: SessionLifecycleDeps, id: string): void {
  try {
    deps.onWidthHoldEnded?.(id);
  } catch (err) {
    console.warn(`[lifecycle] the end of ${id}'s width hold could not be acted on: ${messageOf(err)}`);
  }
}

/** Whether a session's new width waits now, from what the registry holds for it. */
export const holdsWidthNow = (id: string): boolean => holdsWidth(activity.get(id));

function applyFlagEffect(deps: SessionLifecycleDeps, id: string, effect: FlagEffect) {
  if (!effect.next) return;
  const wasHolding = holdsWidthNow(id);
  activity.set(id, effect.next);
  if (wasHolding && !holdsWidth(effect.next)) noteWidthHoldEnded(deps, id);
  claimActivityOwnership(id); // this instance drives this session — persist may write/remove it
  publishActivity(deps, id);
  // Persist so an in-progress turn / the blocked-or-done set survives a restart (ACTIVITY_STATE_FILE).
  persistActivityState((id) => hiddenSessions.has(id));
  if (effect.rearmReap) armReapForDetached(deps, id);
}

export function createSessionLifecycle(deps: SessionLifecycleDeps) {
  return {
    refreshLastResponse,
    cancelReap,
    scheduleReap: (id: string, delayMs?: number) => scheduleReap(deps, id, delayMs),
    armReapForDetached: (id: string) => armReapForDetached(deps, id),
    reap: (id: string) => reap(deps, id),
    publishActivity: (id: string) => publishActivity(deps, id),
    setWorking: (id: string, working: boolean, event?: string) => setFlag(deps, id, "working", working, event),
    setWaiting: (id: string, waiting: boolean, event?: string) => setFlag(deps, id, "waiting", waiting, event),
    /** A dialog opened: `waiting` under the dialog label, written even over an unread mark. */
    raiseDialog: (id: string) => applyFlagEffect(deps, id, dialogEffect(activity.get(id), Date.now())),
    setBackground: (id: string, count: number, event?: string, unawaited?: number) =>
      applyFlagEffect(deps, id, backgroundEffect(activity.get(id), count, event, Date.now(), unawaited)),
    /** The dialogs on record moved on from `previous`: one that opened ends the width hold, and each has a grace of its own. */
    noteDialogsMoved: (id: string, previous: readonly OpenDialog[]) => {
      if (holdsWidth({ ...activity.get(id), dialogs: previous }) && !holdsWidthNow(id)) noteWidthHoldEnded(deps, id);
      armReapForDetached(deps, id);
    },
  };
}
