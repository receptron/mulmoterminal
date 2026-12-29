// The agent hook endpoint: every Stop / Notification / Pre|PostToolUse / SessionStart
// POSTs here. One request fans out to the session's attention flags, a push to the user's
// phone, the tool-call history, the header prompt and the AI title. Split from index.ts
// (#548 step 3g) — the fan-out is what made the route long, not the route itself.
import type { Express, Request, Response } from "express";
import { SESSION_ID_RE } from "../config/env.js";
import { isRecord } from "../../common/isRecord.js";
import { ANTIGRAVITY_PROCESS_HEADER, antigravityHookBody, antigravityTurnPromptOf, isOfOtherAntigravity } from "../agents/antigravity/antigravity-hook.js";
import { bindAntigravityConversationFromHook } from "../session/spawn/agents/antigravity-hook-binding.js";
import { copilotHookBody } from "../agents/copilot/copilot-hook.js";
import { cursorHookBody } from "../agents/cursor/cursor-hook.js";
import { codexHookBody } from "../agents/codex/codex-hook.js";
import { recordCursorStop } from "../agents/cursor/cursor-usage.js";
import { ASK_QUESTION_TOOL, parseAskQuestions, type AskQuestionDone, type AskQuestionEvent } from "../../common/askQuestion.js";
import { watchOtherWrites } from "../session/write-to-session.js";
import { dirConfigWriteTarget } from "../config/dir/dir-config.js";
import { writtenFilePath } from "../files/tool-writes.js";
import {
  activityHookEffects,
  claudeOwnSessionId,
  isNudgeOverLeftovers,
  nextHookEvent,
  pushKindFor,
  resolveHookCwd,
  resolveHookSessionId,
  startsOrEndsTurn,
  type TurnFacts,
} from "../session/activity/activity-hook.js";
import { hasTasksRunning } from "../session/activity/activity-transition.js";
import type { AgentHook } from "../session/activity/active-agents.js";
import { hookTurnEndSource, runCompletionHook, type TurnEndSource } from "../session/activity/completion-hooks.js";
import { applyActivityEffects } from "../session/activity/apply-activity-effects.js";
import { messageOf } from "../errors.js";
import { noteAgentHook, noteUnattachedHook } from "../session/agent-startup.js";
import { hasJustEnded } from "../session/just-ended.js";
import { noteTurnHeard } from "../session/activity/restored-working.js";
import { headerHookEffect } from "../session/activity/header-hook.js";
import { speaksForConversation } from "../session/activity/conversation-hook.js";
import { activity, claudeSessionIds, lastHookEvent, lastPrompts, lastResponses, permissionAsks, promptCounts, ptys } from "../session/registry.js";
import { PERMISSION_DIALOG, PERMISSION_REQUEST_EVENT, askOutlivedBy } from "../session/permissionPrompt.js";
import { noteDialogHook, openDialogsOf } from "../session/activity/dialog-record.js";
import type { OpenDialog } from "../session/activity/open-dialogs.js";
import { SUBAGENT_STOP_EVENT, countOf, endsTurn, firedBySubagent, runningTasksOf, subagentIdOf } from "../session/activity/background-tasks.js";
import {
  dropPendingResult,
  endTurnOfClosed,
  forgetLeftovers,
  settleAtIdleNudge,
  stopWaitingForEarlierTasks,
  watchLeftovers,
} from "../session/activity/turn-leftovers.js";
import {
  clearedClaudeIdOf,
  clearedTranscripts,
  followForkedTranscript,
  forkedFromOf,
  forgetClearedTranscript,
  markTranscriptCleared,
  transcriptIdOf,
  unfollowFork,
} from "../session/transcript/cleared-transcripts.js";
import { changesConversation, conversationMove, type ConversationMoveInput } from "../session/transcript/conversation-move.js";
import { createKeySerializer } from "../infra/async/serialize-per-key.js";
import { latestUserPrompt, readLatestResponse } from "../session/session-reads.js";
import { notifyTaskFinished } from "../session/activity/task-push.js";
import { preferredHeaderPrompt } from "../session/transcript/transcript.js";
import { failPendingTranslation } from "../session/scheduled/translation-worker.js";
import type { SessionActivityDeps } from "../session/activity/session-activity-deps.js";
import { publishesDirConfig, toolHookRecord, type ToolCallEnd, type ToolCallStart, type ToolHookPayload } from "../session/activity/tool-hook.js";

// The header shows one line, so a longer prompt is stored truncated rather than in full.

export interface HookDeps extends SessionActivityDeps {
  recordToolCallStart: (sessionId: string, call: ToolCallStart) => Promise<void>;
  recordToolCallEnd: (sessionId: string, call: ToolCallEnd) => Promise<void>;
  /** Tell clients watching that directory to re-read its .mulmoterminal.json. */
  publishDirConfig: (cwd: string) => void;
  publishFileWrite: (file: string) => void;
  /** Tell an open prompts pane that this session's list just grew. Its own channel because the
   *  activity row cannot carry it — see common/promptChannel.ts. */
  publishPromptSubmitted: (sessionId: string) => void;
  /** Offer a live AskUserQuestion dialog's choices to the pane. No-op while the switch is off. */
  publishQuestion: (event: AskQuestionEvent | AskQuestionDone) => void;
  /** Which port this host's UI answers on, so a receiver can open it instead of guessing. */
  uiPort: string;
  /** A turn ended on a usage limit (#2919). Absent: nothing reacts to one. */
  onRateLimited?: (sessionId: string) => void;
  /** A live session's turn ended normally — the moment it can move without interrupting work.
   *  `reply` is what the Stop itself says the turn ended with, when it says. */
  onTurnEnded?: (sessionId: string, reply?: string) => void;
  /** The session moved to another conversation (a `/clear`, a `/resume` to or from ours): whatever
   *  the previous one was told, this one was not. */
  onConversationChanged?: (sessionId: string) => void;
  /** The dialogs on record moved on from `previous`. A dialog in a viewed cell is known only from
   *  this, since such a cell never raises `waiting` (#3895). Absent: nothing reacts to it. */
  noteDialogsMoved?: (sessionId: string, previous: readonly OpenDialog[]) => void;
  /** Which agent of a live session a hook came from (#4387). Absent: nothing counts them. */
  countAgentHook?: (sessionId: string, hook: AgentHook) => void;
  /** A session was heard from (#4387), attached or not. Absent: nothing watches for silence. */
  noteReport?: (sessionId: string) => void;
}

// Activity hooks update a session's working / needs-attention flags. `active` (this
// session is the user's actively-viewed pane) suppresses the attention flag — see
// activityHookEffects for why a mere attached socket doesn't count in the grid.
/** Which agent's turn a hook reports, and the prompt that turn answered where the agent gives it. */
interface HookTurn {
  source: TurnEndSource;
  turnPrompt: string | undefined;
}

// What the turn left running, from the hook that ends it to the one that starts the next.
function followLeftovers(deps: HookDeps, sessionId: string, fields: HookFields, facts: TurnFacts): void {
  const { event, tasks, lastAssistantMessage: reply } = fields;
  const push = () => void notifyTaskFinished(sessionId, "finished", { message: "", reply }, deps.uiPort);
  const onFailure = (err: unknown) => console.error(`[leftovers] ${sessionId}: ${messageOf(err)}`);
  if (isNudgeOverLeftovers(event, fields.notificationType, facts)) void settleAtIdleNudge(deps, sessionId, push).catch(onFailure);
  if (tasks && facts.backgroundTasks) void watchLeftovers(deps, sessionId, { tasks, push }).catch(onFailure);
}

// Before anything is awaited: a look that ends meanwhile must not speak for a turn or a conversation that is over.
function supersedeLeftovers(sessionId: string, { event, turn }: HookFields, body: Record<string, unknown>): void {
  const isTurnBoundary = startsOrEndsTurn(event, turn);
  if (isTurnBoundary) forgetLeftovers(sessionId);
  if (isTurnBoundary || (event === "SessionStart" && changesConversation(moveInputOf(sessionId, body)))) dropPendingResult(sessionId);
}

function handleActivityHook(deps: HookDeps, sessionId: string, turn: HookTurn, active: boolean, fields: HookFields) {
  const { event } = fields;
  const facts: TurnFacts = { ...fields.turn, hasLeftovers: hasTasksRunning(activity.get(sessionId)) };
  if (event === "Stop" && fields.tasks === undefined) stopWaitingForEarlierTasks(deps, sessionId);
  applyActivityEffects(deps, sessionId, activityHookEffects(event, active, fields.notificationType, facts), event);
  // Push regardless of `active` — the phone is elsewhere, unlike the attention beep.
  // A finished turn (Stop) and a blocked one (Notification) both reach here; the kind
  // decides the wording. Stop is one event per finished turn, so this fires once even
  // though a background Stop publishes twice.
  //
  // The payload is handed over whole: what a push can say about this moment is what the hook
  // reported about it, and reading either half back off disk is what put the user's own prompt
  // on their phone (#1696).
  const kind = pushKindFor(event, fields.notificationType, facts);
  if (kind) void notifyTaskFinished(sessionId, kind, { message: fields.message, reply: fields.lastAssistantMessage }, deps.uiPort);
  followLeftovers(deps, sessionId, fields, facts);
  // A finished turn is the ONLY success signal a PTY-hosted agent gives us (#1070). It is not
  // a process exit — `claude` sits at its prompt afterwards — so a worker that never reaches
  // Stop (blocked on a permission dialog nobody can answer, or dead before its first turn) is
  // exactly the failed refresh, and reap reports it as such. No-op unless a hook is registered,
  // which a hidden feeds worker does — and, since #1188, a hidden CLAUDE spawnBackgroundChat.
  // Claude, copilot and cursor all reach here — the latter two by translation (copilot-hook.ts,
  // cursor-hook.ts) — so this line is no longer claude-only, and the sentence that said it was is
  // gone rather than reworded. What keeps the behaviour unchanged is the registration side, not
  // this one: `runCompletionHook` is a no-op unless a hook was registered for the session, and
  // spawnBackgroundChat registers one only for claude, for the reason its own comment now gives.
  if (event === "Stop") reportTurnDone(sessionId, turn);
}

function reportTurnDone(sessionId: string, turn: HookTurn): void {
  void runCompletionHook(sessionId, { didError: false }, turn.source, turn.turnPrompt).catch((err) => console.error(`[completion-hook] ${messageOf(err)}`));
}

// The tool fields of a hook body. Read rather than trusted: the payload is whatever the hook
// POSTed, and the `unknown` fields are forwarded to toolHookRecord without being opened here.
const toolPayload = (body: Record<string, unknown>): ToolHookPayload => ({
  tool_use_id: typeof body.tool_use_id === "string" ? body.tool_use_id : undefined,
  tool_name: typeof body.tool_name === "string" ? body.tool_name : undefined,
  tool_input: body.tool_input,
  tool_output: body.tool_output,
  tool_response: body.tool_response,
  duration_ms: typeof body.duration_ms === "number" ? body.duration_ms : undefined,
  agent_id: typeof body.agent_id === "string" ? body.agent_id : undefined,
});

// A live AskUserQuestion dialog, offered to the pane as buttons (#1679). It rides the hook that
// ALREADY reports every tool call, so nothing extra is registered with Claude Code — the choices
// have been arriving here all along, unread. Nothing is answered from this side: the pane types
// into the same dialog the terminal is showing, which is what lets either end answer it.
// The main agent's only, as openQuestionOf reads it: a subagent's would take over the main dialog's watch.
function offerQuestion(deps: HookDeps, sessionId: string, call: ToolCallStart): void {
  if (call.toolName !== ASK_QUESTION_TOOL || !call.toolUseId || call.agentId) return;
  const questions = parseAskQuestions(call.toolInput);
  if (!questions) return;
  // From here, count what anyone else types into this session: it is what tells an answer that the
  // dialog is no longer the one it was computed for (#1685).
  watchOtherWrites(sessionId, call.toolUseId);
  deps.publishQuestion({ sessionId, toolUseId: call.toolUseId, questions });
}

// The other half, and not optional: PostToolUse is how the pane learns the dialog CLOSED, whether
// it was answered in the terminal, answered from the pane, or cancelled with Esc. Without it the
// buttons stay live over a prompt, where the keys they send would walk the input history and
// submit whatever they landed on.
function closeQuestion(deps: HookDeps, sessionId: string, call: ToolCallStart): void {
  if (call.toolName !== ASK_QUESTION_TOOL || !call.toolUseId || call.agentId) return;
  deps.publishQuestion({ sessionId, toolUseId: call.toolUseId, done: true });
}

// Pre/PostToolUse hooks feed the per-session tool-call history; toolHookRecord decides what
// each event means and this applies it.
async function handleToolHook(deps: HookDeps, sessionId: string, event: string, p: ToolHookPayload, cwd: string | undefined) {
  const record = toolHookRecord(event, p);
  if (record?.phase === "start") {
    await deps.recordToolCallStart(sessionId, record.call);
    if (!hasJustEnded(sessionId)) offerQuestion(deps, sessionId, record.call);
  }
  if (record?.phase === "end") {
    await deps.recordToolCallEnd(sessionId, record.call);
    closeQuestion(deps, sessionId, record.call);
  }
  // A SUCCESSFUL write to <dir>/.mulmoterminal.json is the live-reload signal: the hook that already
  // reports every tool call tells the client to re-read that directory's config, so no fs watchers.
  // `cwd` is the request-wide resolved cwd (body.cwd over the spawn dir) — a relative file_path
  // must resolve against the same directory the header path uses, not the stale spawn cwd.
  if (publishesDirConfig(event)) {
    const target = dirConfigWriteTarget(p.tool_name, p.tool_input, cwd ?? null);
    if (target) deps.publishDirConfig(target);
    // The same hook is the editor's change feed: a file open in the Files pane may be the one
    // this call just rewrote, and the pane would otherwise not find out until it tried to save.
    const written = writtenFilePath(p.tool_name, p.tool_input, cwd ?? null);
    if (written) deps.publishFileWrite(written);
  }
}

// Track the prompt the cell header shows for a session, from a UserPromptSubmit
// hook. On the FIRST live prompt after a (re)start/resume the in-memory baseline is
// empty, so seed it from the transcript's meaningful prompt — otherwise a trivial
// ack ("ok") would overwrite the restored task. (Brand-new sessions have no
// transcript yet => null => the new prompt becomes the first shown.) Then keep the
// last MEANINGFUL prompt (preferredHeaderPrompt) while still tracking the latest for
// an all-trivial session.
async function trackPromptForHeader(sessionId: string, prompt: string, cwd: string | undefined) {
  // From the transcript the cell is in now. Never ours once claude moved off it: that is the
  // conversation the user left, and the mark outlives the restart that emptied `lastPrompts`,
  // which is the only time this branch is reached after a move (#1085).
  const transcriptId = transcriptIdOf(sessionId);
  if (!lastPrompts.has(sessionId) && transcriptId !== null) {
    const seeded = cwd ? await latestUserPrompt(cwd, transcriptId) : null;
    // Not if the session moved while that read ran: the prompt is from the conversation it left.
    if (seeded && transcriptIdOf(sessionId) === transcriptId) lastPrompts.set(sessionId, seeded);
  }
  lastPrompts.set(sessionId, preferredHeaderPrompt(lastPrompts.get(sessionId) ?? null, prompt));
}

const claudeIdOf = (body: Record<string, unknown>): string | null => claudeOwnSessionId(body.session_id, (id) => SESSION_ID_RE.test(id));

/** Remember the id claude reports for ITSELF, when the body names a usable one. It is what lets
 *  the prompts pane keep reading a session whose id claude has re-minted — see registry.ts. */
function rememberClaudeSessionId(sessionId: string, event: string, body: Record<string, unknown>): void {
  if (!speaksForConversation(event, body.source)) return;
  const claudeId = claudeIdOf(body);
  if (claudeId) claudeSessionIds.set(sessionId, claudeId);
}

// A `/clear` or an in-session `/resume` moved the cell to another conversation, so the header must stop
// showing the one it left. It is set from the transcript the cell moved to — empty after a `/clear`,
// the picked conversation's last exchange after a `/resume` — and "" when there is nothing to read,
// because an empty string beats the `?? transcriptPrompt` fallback in /api/session. `forgetTitle`
// drops the AI title so it is regenerated from that transcript (leaving it in `aiTitles` — even as
// "" — would read as "already titled" and suppress that regeneration).
//
// Setting the header alone does not hold: ours is frozen on the conversation the cell left, and the
// readers that run at the next turn end would put its title and reply straight back (#1085).
// `markTranscriptCleared` is what sends them to the successor instead.
//
// Publish LAST, and after the mark is durable: the publish itself re-reads the reply for a session
// that is `waiting`, which must read the successor and not ours.
async function clearHeaderPrompt(deps: HookDeps, sessionId: string, claudeId: string | null, cwd: string | undefined): Promise<void> {
  // The mark carries claude's NEW id as well as the moment, because the prompts pane needs both to
  // find the new conversation in claude's seamless prompt history — and a restart that remembers
  // only the boundary leaves that pane empty until the next hook (#1749). This hook is where the id
  // is announced, so it is passed rather than read back from the live mapping.
  await markTranscriptCleared(sessionId, cwd, claudeId ?? undefined);
  await showConversationMovedTo(deps, sessionId, cwd);
}

// What was shown is of the conversation it left, and would be read before the one it is in now.
function forgetShownConversation(deps: HookDeps, sessionId: string): void {
  lastPrompts.delete(sessionId);
  lastResponses.delete(sessionId);
  deps.forgetTitle(sessionId);
}

// The mark is for the next start of the session, and is kept whoever is left. The rest is for its cell.
async function showConversationMovedTo(deps: HookDeps, sessionId: string, cwd: string | undefined): Promise<void> {
  if (hasJustEnded(sessionId)) return forgetShownConversation(deps, sessionId);
  await showCurrentConversation(sessionId, cwd);
  if (hasJustEnded(sessionId)) return forgetShownConversation(deps, sessionId);
  deps.forgetTitle(sessionId);
  deps.publishActivity(sessionId);
}

// Header-prompt / AI-title side effects of a hook, per event: track the submitted prompt
// (UserPromptSubmit), drop it when the conversation moves (SessionStart), or (re)generate the
// AI title once a turn's reply is on disk (Stop). Kept out of the route so its branching
// doesn't inflate the handler. Runs before handleActivityHook so the activity publish it
// triggers already carries the new lastPrompt.
async function applyHeaderHooks(deps: HookDeps, sessionId: string, event: string, body: Record<string, unknown>, cwd: string | undefined): Promise<void> {
  if (event === "SessionStart") return conversationMoves(sessionId, () => applyConversationMove(deps, sessionId, body, cwd));
  const effect = headerHookEffect(event, body);
  if (!effect) return;
  if (effect.kind === "prompt") {
    await trackPromptForHeader(sessionId, effect.text, cwd);
    if (hasJustEnded(sessionId)) return;
    deps.noteTitleTurn(sessionId, effect.text);
    // Here rather than off the activity publish below: that one is suppressed when the working
    // flag does not MOVE, so a prompt sent into a turn that is already running announces nothing —
    // and interrupting a running turn is the case the prompts pane exists for (#1748). This is the
    // one place that knows a REAL prompt arrived, injected text having been filtered out already.
    deps.publishPromptSubmitted(sessionId);
    return;
  }
  void deps.maybeGenerateTitle(sessionId, cwd);
}

const moveInputOf = (sessionId: string, body: Record<string, unknown>): ConversationMoveInput => ({
  source: body.source,
  sessionId,
  claudeId: claudeIdOf(body),
  recordedSuccessor: clearedClaudeIdOf(sessionId),
  marked: clearedTranscripts.has(sessionId),
  recordedForkedFrom: forkedFromOf(sessionId),
});

// A `/clear` or an in-session `/resume` moved claude to another transcript, or a `/resume` brought
// it back to ours (conversation-move.ts). Either way the header shows the conversation it is now in.
async function applyConversationMove(deps: HookDeps, sessionId: string, body: Record<string, unknown>, cwd: string | undefined): Promise<void> {
  const claudeId = claudeIdOf(body);
  const move = conversationMove(moveInputOf(sessionId, body));
  if (move === "mark" || move === "unmark") deps.onConversationChanged?.(sessionId);
  if (move === "mark") return clearHeaderPrompt(deps, sessionId, claudeId, cwd);
  // The same conversation under another id: the header and title still describe it (#3538). The
  // cell keeps reading what it reads now until the fork holds the conversation (#3860).
  if (move === "follow" && claudeId) return followForkedTranscript(sessionId, cwd, claudeId, transcriptIdOf(sessionId) ?? undefined);
  if (move === "unfollow") return unfollowFork(sessionId, cwd);
  if (move === "unmark") return returnToOwnConversation(deps, sessionId, cwd);
}

// One SessionStart at a time per session: each moves the mark and then reads the header from the
// conversation it moved to, and two overlapping would let the first store a header for the
// conversation the second moved away from.
const conversationMoves = createKeySerializer();

// The header's prompt and reply, from the transcript the cell is in after the move; "" when there is
// nothing to read, which beats the `?? transcriptPrompt` fallback in /api/session.
async function showCurrentConversation(sessionId: string, cwd: string | undefined): Promise<void> {
  const transcriptId = transcriptIdOf(sessionId);
  const prompt = transcriptId && cwd ? await latestUserPrompt(cwd, transcriptId) : null;
  lastPrompts.set(sessionId, prompt ?? "");
  lastResponses.set(sessionId, (transcriptId && cwd ? readLatestResponse(transcriptId, cwd) : null) ?? "");
}

// A `/resume` back to our own id: the header and title were read from the conversation the cell
// left, so they are re-read from ours, the same way a move away sets them.
async function returnToOwnConversation(deps: HookDeps, sessionId: string, cwd: string | undefined): Promise<void> {
  await forgetClearedTranscript(sessionId);
  await showConversationMovedTo(deps, sessionId, cwd);
}

// The scalar fields the handler reads straight off a hook body, checked once here so the flow
// below reads as flow. Every one is a string on a well-formed payload and anything at all on a
// malformed one, which is why none of them is taken on trust.
function hookFields(body: Record<string, unknown>) {
  const subagent = firedBySubagent(body.agent_id);
  const named = typeof body.hook_event_name === "string" ? body.hook_event_name : "";
  // A subagent's end ends no turn of the session's.
  const event = subagent && endsTurn(named) ? SUBAGENT_STOP_EVENT : named;
  const tasks = endsTurn(event) ? runningTasksOf(body.background_tasks) : undefined;
  return {
    event,
    toolName: typeof body.tool_name === "string" ? body.tool_name : undefined,
    message: typeof body.message === "string" ? body.message : "",
    // What a Stop says the turn ended with. Claude Code hands the reply to the very event that
    // reports the turn, so the push no longer has to reconstruct it from the transcript (#1696).
    // Absent on a Claude Code that predates the field, which is why nothing downstream requires it.
    lastAssistantMessage: typeof body.last_assistant_message === "string" ? body.last_assistant_message : undefined,
    // Which KIND of notification — a subagent finishing arrives here as `agent_completed`, and
    // must not be read as the agent waiting on the user (#874).
    notificationType: typeof body.notification_type === "string" ? body.notification_type : undefined,
    // What a StopFailure says the turn failed on (`rate_limit`, `overloaded`, …).
    errorType: typeof body.error_type === "string" ? body.error_type : undefined,
    tasks,
    turn: { backgroundTasks: countOf(tasks), subagent },
    agentId: subagentIdOf(body.agent_id),
  };
}

type HookFields = ReturnType<typeof hookFields>;

/** One header value as a string. express hands back `string | string[] | undefined`, and a repeated
 *  header is not a hook we sent — reading the array's first entry would accept a forged second one
 *  alongside ours, so a repeat is simply not a value. */
const readHeader = (value: string | string[] | undefined): string | undefined => (typeof value === "string" ? value : undefined);

// Agent hooks (Stop / Notification / Pre|PostToolUse / SessionStart) POST their payload here so
// we can flag which background sessions have new activity / build tool history.
const CODEX_AGENT = "codex";

/** Which agents speak their own hook vocabulary, and what turns it into claude's. An agent absent
 *  from here is claude-shaped and its body is passed through untouched.
 *
 *  A MAP, not an object, and for the same reason `terminal-ws-path.ts` gives for its own: the key
 *  is an attacker-controlled request header, and a plain object answers `__proto__` with
 *  `Object.prototype` — truthy, then called as a function, then a 500 (Codex round 15 of #2065).
 *  A Map has no prototype chain to walk into. */
const TRANSLATE_HOOK = new Map<string, (hookName: string | undefined, payload: unknown) => Record<string, unknown> | null>([
  ["copilot", copilotHookBody],
  ["cursor", cursorHookBody],
  [CODEX_AGENT, codexHookBody],
  ["antigravity", antigravityHookBody],
]);

// What a turn's end sets off beyond the activity flags. A hidden translation worker that ends its
// turn while still pending never called submitTranslation — fail it now rather than hang until the
// timeout (when it DID submit, the entry is already resolved and the reject is a no-op). A turn that
// failed on a usage limit may move a rotated session to another credential (#2919).
function handleTurnEnd(deps: HookDeps, sessionId: string, live: boolean, fields: HookFields): void {
  if (fields.event === "Stop") failPendingTranslation(sessionId, "[translation] worker ended its turn without calling submitTranslation");
  if (live && fields.event === "Stop") deps.onTurnEnded?.(sessionId, fields.lastAssistantMessage);
  if (live && fields.event === "StopFailure" && fields.errorType === "rate_limit") deps.onRateLimited?.(sessionId);
}

/** Which agent's hook it is, and whether that agent is one the user started beside the session's own. */
interface HookSender {
  agent: string;
  isOther: boolean;
}

/** A hook as it came, before what is read off it. */
interface HookPost {
  sender: HookSender;
  raw: Record<string, unknown>;
  body: Record<string, unknown>;
}

// The agent is gone. A hook of its does what it always does, less what would be shown: no mark, no push, no row, and no tool
// call that starts, for it would read as running. Leave out anything else here, and what waits for it waits on (a build for
// its step, the next start for the conversation to resume).
async function handleLateHook(deps: HookDeps, sessionId: string, post: HookPost, fields: HookFields): Promise<void> {
  if (fields.event === "SessionStart") await applyHeaderHooks(deps, sessionId, fields.event, post.body, resolveHookCwd(post.body.cwd, undefined));
  await settleAfterEnd(deps, sessionId, post, fields);
}

async function settleAfterEnd(deps: HookDeps, sessionId: string, { sender, raw, body }: HookPost, fields: HookFields): Promise<void> {
  const { event } = fields;
  if (sender.agent === "antigravity" && !sender.isOther) bindAntigravityConversationFromHook(sessionId, raw);
  settleRecordOfClosed(sessionId, fields);
  if (event === "Stop") reportTurnDone(sessionId, hookTurnOf(sender.agent, raw));
  const payload = toolPayload(body);
  if (toolHookRecord(event, payload)?.phase === "end") {
    await handleToolHook(deps, sessionId, event, payload, resolveHookCwd(body.cwd, undefined));
  }
  handleTurnEnd(deps, sessionId, false, fields);
  console.log(`[hook] ${event} for ${sessionId} came after its end`);
}

// The idle nudge says that no turn runs, as an end does, but names none: the label stays.
function settleRecordOfClosed(sessionId: string, { event, notificationType }: HookFields): void {
  if (endsTurn(event)) endTurnOfClosed(sessionId, event);
  else if (event === "Notification" && notificationType === "idle_prompt" && !activity.get(sessionId)?.working) endTurnOfClosed(sessionId);
}

const hookTurnOf = (agent: string, raw: Record<string, unknown>): HookTurn => ({
  source: hookTurnEndSource(agent),
  turnPrompt: agent === "antigravity" ? antigravityTurnPromptOf(raw) : undefined,
});

/** The header hooks read the transcript, and the session may be closed meanwhile. What they kept for it then goes again. */
function endedDuringHeaderHooks(sessionId: string): boolean {
  if (!hasJustEnded(sessionId)) return false;
  lastPrompts.delete(sessionId);
  lastResponses.delete(sessionId);
  return true;
}

// Everything a hook from a session with a well-formed id sets off, in the order the comments below
// depend on.
async function handleSessionHook(
  deps: HookDeps,
  sessionId: string,
  { agent, isOther }: HookSender,
  raw: Record<string, unknown>,
  body: Record<string, unknown>,
  fields: HookFields,
) {
  const { event, toolName } = fields;
  const entry = ptys.get(sessionId);
  // Before the awaited work and the early return below: whatever a hook says, the session is not silent.
  deps.noteReport?.(sessionId);
  // As it arrives, for the reason given below, and attached or not: a session a restart left in tmux posts
  // before anything attaches to it, and nothing else may be known of it yet.
  const { tool_use_id: toolUseId } = toolPayload(body);
  const { agentId, notificationType } = fields;
  const previousDialogs = openDialogsOf(sessionId);
  noteDialogHook(sessionId, { event, at: Date.now(), agentId, source: body.source, notificationType, toolName, toolUseId, toolInput: body.tool_input });
  if (openDialogsOf(sessionId) !== previousDialogs) deps.noteDialogsMoved?.(sessionId, previousDialogs);
  // Attached or not: a turn heard of now is not the one a restart restored. Codex's turns are told by its rollout alone.
  if (agent !== CODEX_AGENT) noteTurnHeard(sessionId);
  // Recorded here and nowhere else: the dialog it reports is already known to every flag through
  // PreToolUse and the Notification that follows, so this event moves none of them — it only says
  // which call the dialog is about (#4027).
  if (event === PERMISSION_REQUEST_EVENT) return notePermissionAsk(entry ? sessionId : null, fields, body.tool_input);
  // As it ARRIVES, before any awaited work below: recorded later, a slow hook finishing second would
  // overwrite the one after it, or write the record back after its session was reaped. Every hook,
  // whatever flag it moves, and live sessions only — nothing reaps an id with no pty.
  if (entry) noteHookEvent(sessionId, fields);
  else noteUnattachedHook(sessionId);
  supersedeLeftovers(sessionId, fields, body);
  const active = entry?.active === true;
  const cwd = resolveHookCwd(body.cwd, entry?.cwd);
  await applyHeaderHooks(deps, sessionId, event, body, cwd);
  if (endedDuringHeaderHooks(sessionId)) return settleAfterEnd(deps, sessionId, { sender: { agent, isOther }, raw, body }, fields);
  // AFTER the header hooks, so a `/clear` empties the chain first and the id this very hook
  // carries — claude's new one — is the first of the new conversation rather than the last of
  // the ended one. Off every hook that speaks for the conversation, not just a prompt: the chain
  // lives in memory, so the sooner after a restart it is re-learned the shorter the window in which
  // a reissued id reads as ours (#1749).
  rememberClaudeSessionId(sessionId, event, body);
  // Before the activity publish below, so the row it mirrors to the phone already carries this
  // hook's phase (a turn's first Edit must read as "editing" in the same push, not the next one).
  // Live sessions only: a tracked turn is reclaimed by reap, which itself does nothing without a
  // pty — so tracking an id with no pty (any well-formed uuid may be posted here) would never be
  // reclaimed. A session whose pty is gone simply reports no phase, as it does before its first tool.
  if (entry) deps.noteWorkPhase(sessionId, event, toolName);
  if (entry) deps.countAgentHook?.(sessionId, fields);
  // Cursor's token counts, taken off the RAW payload rather than the translated body: they are
  // cursor's own fields and claude has no counterpart for the translation to carry them in. The
  // only agent recorded here, because it is the only one that states its usage nowhere a badge
  // poll could read it back (cursor-usage.ts).
  //
  // BEFORE the activity publish below, for noteWorkPhase's reason one line up: that push is what
  // moves the cell out of `working`, and the cell answers that transition by re-reading its
  // badges. Recorded afterwards, the read could arrive first and show the turn before this one.
  //
  // LIVE SESSIONS ONLY, for noteWorkPhase's OTHER reason, and here it is a leak rather than a
  // no-op: cursor's hook file is machine-global, so a cursor the user started in their own
  // terminal posts here too. Its id has no pty, so nothing ever reaps it — an entry recorded for
  // it would sit in the map for the life of the process, once per such session (CodeRabbit on
  // #2071). A session of ours always has an entry: its pty is what the hook is reporting about.
  if (entry && agent === "cursor" && event === "Stop") recordCursorStop(sessionId, raw);
  // Before the activity publish below for the same reason: a turn's first hook can be the moment its
  // conversation is known, and the cell's badges are read from it. Published here as well, since a
  // Stop on a cell already idle moves no flag and so publishes nothing below.
  if (agent === "antigravity" && !isOther && bindAntigravityConversationFromHook(sessionId, raw)) deps.publishActivity(sessionId);
  handleActivityHook(deps, sessionId, hookTurnOf(agent, raw), active, fields);
  await handleToolHook(deps, sessionId, event, toolPayload(body), cwd);
  handleTurnEnd(deps, sessionId, entry !== undefined, fields);
  console.log(`[hook] ${event} for ${sessionId}`);
}

async function handleHookRequest(deps: HookDeps, req: Request, res: Response) {
  // express hands `req.body` back as `any`, so every field below is read through a check —
  // this is a request body from outside, not a shape anything has verified.
  //
  // A COPILOT or CURSOR hook arrives here too, in that agent's own vocabulary, and is translated
  // into claude's before anything reads it. One endpoint rather than three because
  // everything past this line — the flags, the push, the tool history, the header — is written
  // against claude's event names, and a second vocabulary would mean a second copy of all of it.
  // The agent says so in a header. For copilot the payload does not carry the event name at all;
  // for cursor it does, but the registering side always knows it, and reading it from the header
  // keeps the two branches identical.
  const raw: Record<string, unknown> = isRecord(req.body) ? req.body : {};
  const agent = readHeader(req.headers["x-mt-agent"]) ?? "";
  const translate = TRANSLATE_HOOK.get(agent);
  const body = translate ? translate(readHeader(req.headers["x-mt-hook"]), raw) : raw;
  // Null means a payload this server cannot act on — an event it does not translate, or one with no
  // session id. Not an error: both hook files are machine-global, so sessions this server never
  // started post here too, and theirs are exactly the ones to answer quietly.
  if (!body) {
    res.json({ ok: true });
    return;
  }
  const sessionId = resolveHookSessionId(req.headers["x-mt-session"], body.session_id, (id) => SESSION_ID_RE.test(id));
  const fields = hookFields(body);
  const { event } = fields;
  if (!sessionId && body.session_id) {
    // Rejecting silently would make hooks look simply broken; the id shape is the
    // precondition for using it as a Firestore doc id and as push routing.
    console.warn(`[hook] ignoring ${event} — session id is not a canonical uuid`);
  }
  const sender = { agent, isOther: isOfOtherAntigravity(readHeader(req.headers[ANTIGRAVITY_PROCESS_HEADER])) };
  if (sessionId && hasJustEnded(sessionId)) await handleLateHook(deps, sessionId, { sender, raw, body }, fields);
  else if (sessionId) await handleSessionHook(deps, sessionId, sender, raw, body, fields);
  res.json({ ok: true });
}

// From here, anything else typed into the session means the dialog may no longer be the one an
// answer would be aimed at — the same counter AskUserQuestion answers read.
// AskUserQuestion fires PermissionRequest too (plans/feat-1679-question-pane.md): that is the question
// dialog, already watched under its own id, and taking it over would refuse every answer to it.
function notePermissionAsk(sessionId: string | null, { toolName, agentId }: HookFields, toolInput: unknown): void {
  if (!sessionId || !toolName || toolName === ASK_QUESTION_TOOL) return;
  permissionAsks.set(sessionId, { toolName, toolInput, ...(agentId ? { agentId } : {}) });
  watchOtherWrites(sessionId, PERMISSION_DIALOG);
}

function noteHookEvent(sessionId: string, fields: HookFields): void {
  const { event, notificationType } = fields;
  noteAgentHook(sessionId);
  if (askOutlivedBy(permissionAsks.get(sessionId), event, fields.agentId)) permissionAsks.delete(sessionId);
  if (event === "UserPromptSubmit") promptCounts.set(sessionId, (promptCounts.get(sessionId) ?? 0) + 1);
  const previous = lastHookEvent.get(sessionId);
  const next = nextHookEvent(previous, event, notificationType, openDialogsOf(sessionId).length > 0) ?? previous;
  if (next !== undefined) lastHookEvent.set(sessionId, next);
}

export function mountHookRoute(app: Express, deps: HookDeps) {
  // Hooks (Stop / Notification / Pre|PostToolUse / SessionStart) POST their payload here so we can
  // flag which background sessions have new activity / build tool history. Claude's arrive in that
  // vocabulary already; copilot's and cursor's are translated into it above.
  // Return the promise rather than dropping it: express 5 forwards a rejected handler
  // to its error middleware, and swallowing it here would turn a failed hook into an
  // unhandled rejection instead of a 500.
  app.post("/api/hook", (req, res) => handleHookRequest(deps, req, res));
  // A pre-flight for the machine-global hook posters (server/agents/cursor/cursor-hooks-file.ts). Their
  // command line outlives this server — a crash skips the exit handler, and a user who edits the
  // hook file makes it one we may no longer rewrite — so before sending a PROMPT and its tool
  // arguments to a bare local port, the poster asks whether the thing listening there is us. The
  // registry check it does first cannot answer that on its own: a crashed instance's entry can
  // name a pid the OS has since recycled, which is the failure #2063 hit twice from the other side
  // (Codex round 17 of #2065).
  //
  // On the hook path deliberately, rather than a new endpoint: it answers for exactly the thing the
  // poster is about to use, and a server that has this route mounted is by definition able to
  // receive the POST.
  app.get("/api/hook", (_req, res) => res.json({ mulmoterminal: true }));
}
