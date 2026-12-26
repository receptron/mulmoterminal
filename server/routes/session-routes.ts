// The session routes: what the sidebar lists, what one session looks like, and the
// attention flags the grid polls. They come out of index.ts last of step 2 (#548) because
// they were the most entangled — every reader they call had to become a module first.
//
// `freshenRosterTitle` is the one thing still injected: re-titling a viewed session spawns
// a summarizer, which belongs to the title machinery index.ts still owns.
import type { Express, Request, Response } from "express";
import { heldSessions, runsUnopenedOnHost } from "../session/agents-at-work.js";
import { stat } from "node:fs/promises";
import os from "node:os";
import { SESSION_ID_RE } from "../config/env.js";
import { replyFiles } from "../session/transcript/reply-files.js";
import type { ReplyFilesResponse } from "../../common/replyFiles.js";
import { normalizeAgent, workspaceForRoute } from "./routeParams.js";
import { cwdForSessionHydrated } from "../session/session-cwd.js";
import { isProbeSessionId } from "../agents/probe/probe-session.js";
import {
  activity,
  activityStateHydrated,
  aiTitles,
  antigravityConversations,
  antigravityConversationsHydrated,
  codexRollouts,
  backgroundSessionsHydrated,
  failedWorkersHydrated,
  unplacedSessionsHydrated,
  placedSessionsHydrated,
  devTerminalCwdsHydrated,
  rememberedSessionDir,
  unplacedSessionRows,
  ptys,
  devTerminalSessions,
  devTerminalSessionsHydrated,
  isBackgroundSession,
  lastPrompts,
  lastResponses,
  sessionMemos,
  sessionMemosHydrated,
  sessionCollections,
  sessionCollectionsHydrated,
  setSessionMemo,
  translationWorkerIds,
} from "../session/registry.js";
import {
  claudeDiskStats,
  collectPendingSessions,
  EMPTY_SUMMARY,
  readSessionMeta,
  readSessionSummary,
  sessionLastTurn,
  transcriptFilesIn,
  sessionPrompts,
  sessionTimeline,
  type SessionSummary,
} from "../session/session-reads.js";
import { formatHandoff, formatRelay, type HandoffShape } from "../session/transcript/handoff-text.js";
import { DEFAULT_RELAY_LIMITS, isRelayMark } from "../session/transcript/relay-range.js";
import { readRelay } from "../session/transcript/relay-read.js";
import { isRelayDest, type RelayMarkKey } from "../session/transcript/relay-marks.js";
import { relayMarkOf, setRelayMark } from "../session/transcript/relay-mark-store.js";
import { currentBranch } from "../git/git-status.js";
import { agentHomeChoices, codexSessionRoot, codexSessionsUnder } from "../session/session-home.js";
import { runningKeyOf, runningSessionKeys, sessionAttached, sessionOccupancyOf, survivorSnapshot } from "../session/dir-session.js";
import type { SessionOccupancy } from "../../common/sessionOccupancy.js";
import type { SessionRunning } from "../../common/sessionRunning.js";
import { tmuxAttachedCountsAsync, tmuxHeldSessionIdsAsync } from "../infra/process/tmux.js";
import { listCodexSessions } from "../agents/codex/codex-sessions.js";
import { codexSessionName } from "../agents/codex/codex-session-name.js";
import { listCopilotSessionsForCwd } from "../agents/copilot/copilot-sessions.js";
import { listCursorSessionsForCwd } from "../agents/cursor/cursor-sessions.js";
import { antigravityBrainRoot } from "../agents/antigravity/antigravity-session.js";
import { antigravityConversationName, listAntigravitySessions } from "../agents/antigravity/antigravity-sessions.js";
import { grokSessionsRoot } from "../agents/grok/grok-session.js";
import { listGrokSessions } from "../agents/grok/grok-sessions.js";
import { listMuseSessionsForCwd, museSessionLogPath } from "../agents/muse/muse-session.js";
import { museConversations, museConversationsHydrated } from "../session/registry.js";
import { conversationSessionKeys, type AgentConversation } from "../session/list/agent-conversations.js";
import { AGENT_SESSION_LIST_PATHS } from "../../common/agentSessionList.js";
import { TERMINAL_AGENTS, type TerminalAgent } from "../../common/sessionAgent.js";
import type { SessionMeta } from "../session/types.js";
import { liveSessionAnswer } from "../session/list/live-sessions.js";
import { parseActivityIds, selectSessionRows } from "../session/list/session-list.js";
import { agentBadges } from "../session/activity/agent-badges.js";
import { agentSessionTitle } from "../agents/agent-session-title.js";
import { agentTitleKind, type AgentTitleKind } from "../../common/agentTitle.js";
import { sessionDetailView } from "../session/list/session-detail-view.js";
import { transcriptIdOf } from "../session/transcript/cleared-transcripts.js";
import { EMPTY_TURN } from "../session/transcript/last-turn.js";
import { parseTranscriptCursor, sessionTranscriptPage } from "../session/transcript/transcript-view-read.js";
import type { SessionAgent } from "../../common/sessionAgent.js";
import { requestBody } from "./requestBody.js";
import { claudePeerName } from "../agents/claude/claude-peer-registry.js";

// Only the most-recent N sessions are listed in the sidebar; older ones aren't
// read or parsed, keeping /api/sessions cheap for projects with many sessions.
const SESSION_LIST_LIMIT = 50;
// Background workers are capped separately (see selectSessionRows) and are behind a filter
// the user has to press, so only the recent handful is worth listing at all.
const BACKGROUND_SESSION_LIST_LIMIT = 10;
// Cap on ids per /api/activity request — a grid can't show more cells than this, and
// it bounds the query string a client can make us parse.
const ACTIVITY_IDS_LIMIT = 200;

export interface SessionRouteDeps {
  /** Kick off a re-title for a session the roster just showed, when it has moved on enough. */
  freshenRosterTitle: (sessionId: string, cwd: string, currentUserTurns: number, diskAiTitle: string | null) => void;
  /** Fan a session's row out on the "sessions" channel, so every OTHER open cell, tab and
   *  phone sees an edited memo without asking. */
  publishActivity: (sessionId: string) => void;
  /** This session's agent, when the host knows it. Consulted by the transcript page for ONE thing:
   *  telling "nothing written" apart from "this agent's conversation has no reader here yet". */
  agentOfSession: (id: string) => SessionAgent | null;
}

/** What the agent's OWN store calls this session, as the response carries it (#2123).
 *
 *  A field of its own rather than a value written into `aiTitle`: that one is managed in memory here
 *  and carries the `/clear` sentinel, neither of which is true of another agent's store label. Claude
 *  never reaches the reader — its title comes out of the summary fold.
 *
 *  Three answers, and the wire already has room for all three. A string; an explicit null, meaning
 *  the store was read and has nothing; or BOTH FIELDS ABSENT, meaning the store could not be read at
 *  all — which the client is required to treat as "keep what is shown" rather than erasing a correct
 *  summary over a momentarily locked database.
 *
 *  `agentTitleKind` rides with the value because the roster cannot tell an opening prompt from a
 *  summary the agent wrote for itself by looking at the string, and it has to: only the first may be
 *  read as a truncation of the prompt row beneath it.
 */
// Claude's fold of the transcript the cell is in, or the empty one for another agent or a cell that
// moved with nothing recorded to follow.
const claudeSummaryOf = (cwd: string, transcriptId: string | null, agent: SessionAgent): Promise<SessionSummary> =>
  agent === "claude" && transcriptId !== null ? readSessionSummary(cwd, transcriptId) : Promise.resolve(EMPTY_SUMMARY);

async function agentTitleFields(cwd: string, id: string, agent: SessionAgent): Promise<{ agentTitle?: string | null; agentTitleKind?: AgentTitleKind | null }> {
  if (agent === "claude" || agent === "shell") return { agentTitle: null, agentTitleKind: null };
  const title = await agentSessionTitle(cwd, id, agent);
  if (title === undefined) return {}; // unreadable store — say nothing at all
  return { agentTitle: title, agentTitleKind: title === null ? null : agentTitleKind(agent) };
}

// The name `/rename` gave the session: claude's came out of the fold, codex's and agy's are in files of their own.
// Those two also write a title of their own there, and nothing marks which is which, so both are shown as the name.
// `undefined` is their "could not tell", which the response carries by leaving the field out.
async function renamedTitle(id: string, agent: SessionAgent, claudeSummary: SessionSummary): Promise<string | null | undefined> {
  if (agent === "claude") return claudeSummary.customTitle;
  if (agent === "codex") return codexSessionName(id, codexSessionRoot(id));
  if (agent !== "antigravity") return null;
  await antigravityConversationsHydrated;
  return antigravityConversationName(antigravityBrainRoot(), antigravityConversations.get(id)?.conversationId ?? id);
}

// Left out rather than null: the client keeps what it shows for a field the body does not carry.
const unknownRenameLeftOut = (renamed: string | null | undefined): { customTitle?: undefined } => (renamed === undefined ? { customTitle: undefined } : {});

// GRID-ONLY (dev_tool): initial per-session status + last prompt, so a grid cell
// can render its header immediately (live updates then arrive via the "sessions"
// pub/sub channel). The single view reads activity straight from that channel.
// ?cwd= locates the transcript so a freshly-resumed session shows its most recent
// prompt; the live in-memory prompt (this process run) takes precedence.
async function sessionDetail(req: Request<{ id: string }>, res: Response, freshenRosterTitle: SessionRouteDeps["freshenRosterTitle"]) {
  const { id } = req.params;
  if (!SESSION_ID_RE.test(id)) return res.status(400).json({ error: "invalid session id" });
  const cwd = workspaceForRoute(req.query.cwd, res, await cwdForSessionHydrated(id));
  if (cwd === null) return;
  await activityStateHydrated; // a reconnect re-fetch must see the restored working/waiting, not idle
  // `?agent=` decides which log the session's own words are read from: the two header badges
  // (#1465) and the exchange behind `lastPrompt` / `lastResponse` (#2121). It defaults to Claude, so
  // a client that does not send it (an older build) gets exactly what it got before.
  const agent = normalizeAgent(req.query.agent);
  // Claude's transcript, read ONLY for claude. Every field it yields describes CLAUDE's
  // conversation, and the id spaces are not disjoint — measured on a fixture, a grok session whose
  // id named a claude transcript came back wearing claude's `ai-title` and claude's work phase.
  // The empty summary is also what the other agents want field by field: their badges come from
  // `agentBadges`, their exchange from `sessionLastTurn`, and neither a work phase nor a title is
  // something claude's file can say about another agent's session. Reading it anyway also cost a
  // stat and a fold per poll to produce fields that were then discarded.
  // The transcript the cell is in now: after a `/clear` or an in-session `/resume` that is not ours.
  const transcriptId = transcriptIdOf(id);
  const claudeSummary = await claudeSummaryOf(cwd, transcriptId, agent);
  let badges = agent === "claude" ? { usage: claudeSummary.usage, context: claudeSummary.context } : await agentBadges(cwd, id, agent);
  // A cell that is actually running Muse but whose persisted `agent` is still "claude" (created
  // before the Muse feature, or reconnecting from an older client) would otherwise show no badge:
  // the Claude transcript has no file for this id, so the read above is empty. Muse's own log
  // answers it, and the header self-heals.
  //
  // Gated rather than run on the empty read alone: empty is also the normal state of every claude
  // cell before its first turn, and the unguarded version folded a session log on each of those
  // polls to answer for a session muse has never heard of.
  //
  // Two gates, cheapest first, because the map alone is not the whole answer (Codex on #1513). The
  // in-memory map knows every session THIS SERVER started as muse, across a restart too — but a
  // history row opened before its spawn recorded the mapping, and a session started from a plain
  // terminal, are muse's own ids and appear in no map of ours. One indexed lookup covers those.
  if (agent === "claude" && badges.context.model === null && badges.usage.inputTokens === 0) {
    await museConversationsHydrated;
    if (museConversations.has(id) || (await museSessionLogPath(id).catch(() => null))) {
      const museFallback = await agentBadges(cwd, id, "muse").catch(() => null);
      if (museFallback && museFallback.context.model !== null) badges = museFallback;
    }
  }
  // The last exchange, from whichever log this agent keeps. Claude's already came out of the fold
  // above — re-reading its transcript to answer the same two fields would double the cost of the
  // busiest route in the app, which is the reason agentBadges leaves claude to the caller too.
  //
  // Everything else was answered from claude's transcript whatever `?agent=` said, so a codex cell
  // — which has no file there at all — left the cockpit roster's `prompt` and `reply` lines blank
  // while the claude cell beside it was filled (#2121). `sessionLastTurn` is the branch that was
  // missing: it reads codex's rollout and cursor's transcript, and answers the agents whose logs
  // have no reader yet with the empty turn, which is what this route was already showing them.
  const exchange = agent === "claude" ? { prompt: claudeSummary.lastPrompt, reply: claudeSummary.lastResponse } : await sessionLastTurn(cwd, id, agent);
  const titleFields = await agentTitleFields(cwd, id, agent);
  // The title Claude Code wrote came back with the read above, so the default source needs no
  // second look at the file — hand it over rather than making the manager go find it (#1772).
  // On the `headless` source this still kicks off a summary; sessionDetailView falls back meanwhile.
  //
  // Claude's only, for the reason the read above is: the manager stores the `ai-title` Claude Code
  // wrote and, on the `headless` source, summarizes claude's TURNS. Handed another agent's session
  // it would re-title it from a file that is not that conversation — and the turn count it rations
  // that work by would be claude's too.
  // Not if the session moved while the summary was read: that title is the conversation's it left.
  if (agent === "claude" && transcriptIdOf(id) === transcriptId) freshenRosterTitle(id, cwd, claudeSummary.userTurns, claudeSummary.aiTitle);
  await sessionMemosHydrated; // a cell seeding on boot must not be told its memo is gone
  await sessionCollectionsHydrated; // and a chat opened from a collection must not lose its mark to a restart
  const renamed = await renamedTitle(id, agent, claudeSummary);
  const view = sessionDetailView(
    { lastPrompt: lastPrompts.get(id), lastResponse: lastResponses.get(id), aiTitle: aiTitles.get(id), memo: sessionMemos.get(id) },
    { lastPrompt: exchange.prompt, lastResponse: exchange.reply, customTitle: renamed ?? null },
    activity.get(id) ?? {},
    transcriptId === null,
  );
  // Outside `view` with `workPhase`, deliberately: `sessionDetailView` exists for the `/clear`
  // precedence rule, and which collection a session was opened from is not a thing `/clear` can
  // change. `null` rather than an absent key, so a cell that switches session clears the mark it
  // was wearing instead of keeping the previous one (#2020).
  const collection = sessionCollections.get(id) ?? null;
  // Claude's only: the registry is Claude Code's. Outside `view` like the collection, since the name
  // belongs to the PROCESS, which `/clear` does not change (#3237).
  const peerName = agent === "claude" ? await claudePeerName(id) : null;
  res.json({
    id,
    cwd,
    ...view,
    ...unknownRenameLeftOut(renamed),
    ...titleFields,
    collection,
    peerName,
    usage: badges.usage,
    context: badges.context,
    workPhase: claudeSummary.workPhase,
  });
}

// The user's one-line note on a session (#1084). An empty text ERASES it — the same route, so a
// cleared input box needs no second endpoint and cannot be half-applied.
async function setMemo(req: Request<{ id: string }>, res: Response, publishActivity: SessionRouteDeps["publishActivity"]) {
  const { id } = req.params;
  if (!SESSION_ID_RE.test(id)) return res.status(400).json({ error: "invalid session id" });
  const { text } = requestBody(req.body);
  if (typeof text !== "string") return res.status(400).json({ error: "text must be a string" });
  await sessionMemosHydrated; // or a write during startup is undone by the file it raced
  try {
    // Awaited: acknowledging before the append lands would show the user a note that is not saved
    // anywhere, and it would then disappear at the next restart with nothing having reported an
    // error. The store rolls its own in-memory value back on failure, so a 500 leaves both sides
    // agreeing that the memo was not written.
    const memo = await setSessionMemo(id, text);
    publishActivity(id);
    // The STORED memo, not the request's: normalization collapses and caps what was typed, and a
    // client that echoed its own text would show something the next reload disagrees with.
    res.json({ id, memo });
  } catch (err) {
    console.error("[api] /api/session/:id/memo failed:", err);
    res.status(500).json({ error: "failed to save the memo" });
  }
}

// Attention state (working / waiting / event) for an explicit set of session ids.
// The grid uses this to seed the status of its OFF-PAGE cells, which /api/sessions
// can't serve: it hides dev-terminal sessions and is capped by the list limit. Reads
// only the in-memory activity map (no disk), so it's cheap to call per grid render.
async function activitySnapshot(req: Request, res: Response) {
  await activityStateHydrated; // the grid re-seeds this on reconnect — must not race hydration back to idle
  const ids = parseActivityIds(req.query.ids, (id) => SESSION_ID_RE.test(id), ACTIVITY_IDS_LIMIT);
  const out: Record<string, { working: boolean; waiting: boolean; event: string | null; background: number; changedAt: number | null }> = {};
  for (const id of ids) {
    const a = activity.get(id) || {};
    out[id] = { working: a.working ?? false, waiting: a.waiting ?? false, event: a.event ?? null, background: a.background ?? 0, changedAt: a.at ?? null };
  }
  res.json(out);
}

// The session a `?session=` route is about, and the directory to answer it from (its own, unless
// `?cwd=` names another) — or null once the refusal has been sent.
async function sessionRouteTarget(req: Request, res: Response): Promise<{ session: string; cwd: string } | null> {
  const { session } = req.query;
  if (typeof session !== "string" || !SESSION_ID_RE.test(session)) {
    res.status(400).json({ error: "invalid session id" });
    return null;
  }
  const cwd = workspaceForRoute(req.query.cwd, res, await cwdForSessionHydrated(session));
  return cwd === null ? null : { session, cwd };
}

// The tool-activity timeline for a session (what the agent ran, newest last), so a
// cell can show "what did it do?" without scrolling the raw transcript.
async function toolTimeline(req: Request, res: Response) {
  const target = await sessionRouteTarget(req, res);
  if (target === null) return;
  const { session, cwd } = target;
  const transcriptId = transcriptIdOf(session);
  res.json(transcriptId === null ? { events: [], truncated: false } : await sessionTimeline(cwd, transcriptId));
}

// What the USER asked this session for, newest last (#1748) — the mirror of the timeline above,
// which answers what the agent then did. Under /api/transcript for the same reason last-turn is:
// /api/session/:id would read "prompts" as a session id.
async function userPrompts(req: Request, res: Response) {
  const target = await sessionRouteTarget(req, res);
  if (target === null) return;
  const { session, cwd } = target;
  res.json(await sessionPrompts(cwd, session, normalizeAgent(req.query.agent)));
}

// The conversation itself, as turns, for the browser's transcript pane (#2112).
//
// The same reader the phone gets over the remoteHost socket — this route keeps the paging cursor the
// phone drops. `?before=` walks BACKWARDS: hand back the cursor the previous page answered with, and
// the page before it arrives. A malformed cursor is rejected rather than answered with the newest
// page, which a client asking for "older" would append to what it already holds, forever.
async function transcriptPage(req: Request, res: Response, agentOfSession: SessionRouteDeps["agentOfSession"]) {
  const target = await sessionRouteTarget(req, res);
  if (target === null) return;
  const { session, cwd } = target;
  // PRESENT but not a string — `?before=a&before=b` arrives as an array — is a bad cursor, not an
  // absent one. Falling back to null answered "give me the older page" with the NEWEST page, which
  // is the reply this cursor exists to prevent: a client would append the turns it already holds
  // (#2115; the reader-side half of the same hole was closed in #2114's review).
  //
  // The parse below would reject today's arrays anyway — they stringify with a comma, which the
  // cursor pattern does not match — but that is a coincidence of the shape, not a rule. This says
  // the rule, so a query parser that one day hands over a single-element array cannot turn it back
  // into a silently accepted cursor.
  const raw = req.query.before;
  if (raw !== undefined && typeof raw !== "string") return res.status(400).json({ error: "invalid cursor" });
  const before = raw === undefined || raw === "" ? null : raw;
  if (before !== null && parseTranscriptCursor(before) === null) return res.status(400).json({ error: "invalid cursor" });
  res.json(await sessionTranscriptPage(cwd, session, before, { agentOf: agentOfSession }));
}

// How a handoff names where it came from. The branch is in it because a reader in another worktree
// of the same repo does not have the sender's files (#3397).
async function originLabel(agent: string, cwd: string): Promise<string> {
  const { branch } = await currentBranch(cwd);
  return branch ? `${agent} · ${branch}` : agent;
}

// A session's last completed exchange, already rendered as the text to paste into ANOTHER
// session's input box (#550). Reading the agent's own log instead of the terminal's screen
// buffer is the whole point: no ANSI frames, no spinner debris, no lines lost to scrollback,
// and a turn boundary that is recorded rather than guessed. The origin line is composed from
// what the server knows, so nothing the client sends ends up inside the text another agent
// will read. Sits under /api/transcript because /api/session/:id would match "last-turn"
// first and read it as a session id.
async function lastTurn(req: Request, res: Response) {
  const target = await sessionRouteTarget(req, res);
  if (target === null) return;
  const { session, cwd } = target;
  const agent = normalizeAgent(req.query.agent);
  // From the conversation the cell is in now, never one a `/clear` or `/resume` left.
  const transcriptId = transcriptIdOf(session);
  const turn = transcriptId === null ? EMPTY_TURN : await sessionLastTurn(cwd, transcriptId, agent);
  // ?as=reply drops the prompt block: the caller is relaying an ANSWER back to whoever
  // asked, and that prompt is the asker's own text coming home.
  const shape: HandoffShape = req.query.as === "reply" ? "reply" : "exchange";
  res.json({ ...turn, text: formatHandoff({ label: await originLabel(agent, cwd), cwd }, turn, undefined, shape) });
}

// The files the last reply names that exist now, absolute, for the strip in the Files pane (#4033).
// The candidates come from the agent's own log on this side; relative ones resolve against the
// session's directory, or the `?cwd=` the other session routes also take.
async function lastTurnFiles(req: Request, res: Response) {
  const target = await sessionRouteTarget(req, res);
  if (target === null) return;
  const { session, cwd } = target;
  const transcriptId = transcriptIdOf(session);
  const turn = transcriptId === null ? EMPTY_TURN : await sessionLastTurn(cwd, transcriptId, normalizeAgent(req.query.agent));
  const files = await replyFiles(turn.reply, cwd, {
    home: os.homedir(),
    windowsPaths: process.platform === "win32",
    isFile: async (absPath) => (await stat(absPath)).isFile(),
  });
  res.json({ files } satisfies ReplyFilesResponse);
}

// Every exchange since the last relay to the asking cell's directory (#3389). Answers the text and
// the marker to record; the marker moves only through relay-mark, once the browser has pasted.
async function relaySince(req: Request, res: Response) {
  const source = await relaySourceOf(req, res);
  if (source === null) return;
  const { cwd, session, key } = source;
  const selection = await readRelay(
    {
      readPage: (before) => sessionTranscriptPage(cwd, session, before),
      lastCompletedPrompt: async () => (await sessionLastTurn(cwd, key.conversation, key.agent)).prompt,
    },
    await relayMarkOf(key),
    DEFAULT_RELAY_LIMITS,
  );
  if (selection.status !== "ok") return res.json({ status: selection.status, text: "", mark: null, count: 0 });
  res.json({
    status: "ok",
    text: formatRelay({ label: await originLabel(key.agent, cwd), cwd }, selection),
    mark: selection.mark,
    count: selection.turns.length,
  });
}

async function relayMark(req: Request, res: Response) {
  const source = await relaySourceOf(req, res);
  if (source === null) return;
  const { mark } = requestBody(req.body);
  if (!isRelayMark(mark)) return res.status(400).json({ error: "invalid relay mark" });
  try {
    await setRelayMark({ ...source.key, mark });
    res.json({ ok: true });
  } catch (err) {
    console.error("[api] /api/transcript/relay-mark failed:", err);
    res.status(500).json({ error: "failed to record where the relay ended" });
  }
}

// The relay's source and destination, all from the query. The conversation is the one the cell is
// in now, as for last-turn; `dest` is only ever a key, never a path that is read.
async function relaySourceOf(req: Request, res: Response): Promise<{ cwd: string; session: string; key: RelayMarkKey } | null> {
  const target = await sessionRouteTarget(req, res);
  if (target === null) return null;
  const { dest } = req.query;
  if (!isRelayDest(dest)) {
    res.status(400).json({ error: "invalid destination directory" });
    return null;
  }
  const conversation = transcriptIdOf(target.session);
  if (conversation === null) {
    res.json({ status: "no-turn", text: "", mark: null, count: 0 });
    return null;
  }
  return { ...target, key: { agent: normalizeAgent(req.query.agent), conversation, dest } };
}

// List the chat sessions for the current project (CLAUDE_CWD), including
// newly-created sessions that aren't persisted to disk yet.
async function sessionList(req: Request, res: Response) {
  try {
    await activityStateHydrated; // list working/waiting from the restored state, not a racing idle
    // Optional ?cwd= scopes the list to that project's on-disk sessions (the grid
    // cell's resume picker). Without it, the classic single view's behavior is
    // unchanged: CLAUDE_CWD + in-memory pending sessions.
    const cwd = workspaceForRoute(req.query.cwd, res);
    if (cwd === null) return;
    const includePending = !req.query.cwd;
    // Wait for the persisted grid-session set before filtering (below), so a chat
    // request racing server boot can't leak previously-hidden grid transcripts. The
    // background and failed sets are awaited for BOTH queries — they decide a flag on the row
    // rather than whether the row is listed, and those flags are answered either way.
    //
    // `failed` especially: the whole value of persisting it is finding out LATER, and the most
    // likely "later" is the first list after a restart. Serving it as false while its log is
    // still being read would lose exactly the case the record exists for (Codex, PR #1188).
    if (includePending) await devTerminalSessionsHydrated;
    await backgroundSessionsHydrated;
    await failedWorkersHydrated;
    await sessionMemosHydrated; // the memo is the row's TITLE when there is one — a race shows the agent's words instead
    // Every claude home: the default, then each configured account (#2215).
    const onDiskStats = await claudeDiskStats(cwd, transcriptFilesIn);
    const onDisk = new Set(onDiskStats.map((s) => s.id));
    // Pending is skipped for a cwd-scoped query (pending sessions aren't tracked per dir).
    const pending = collectPendingSessions(onDisk, includePending);

    // Keep only the most-recent N, then read & parse contents for just those
    // on-disk files (a deleted/corrupt file is dropped, not fatal). Hidden translation
    // workers are dropped first — they're transient internal helpers, not user chats.
    const top = selectSessionRows([...onDiskStats, ...pending], {
      isInternalHelper: (id) => translationWorkerIds.has(id) || isProbeSessionId(id),
      isDevTerminal: (id) => devTerminalSessions.has(id),
      isBackground: (id) => isBackgroundSession(id),
      includePending,
      limit: SESSION_LIST_LIMIT,
      backgroundLimit: BACKGROUND_SESSION_LIST_LIMIT,
    });
    const sessions = (
      await Promise.all(
        top.map((s) =>
          s.kind === "pending"
            ? // Wrapped rather than handed to Promise.all bare: a pending row is already the whole
              // answer, and spelling it as a promise says the two branches meet at the same type.
              Promise.resolve({
                id: s.id,
                title: s.title,
                mtime: s.mtime,
                working: s.working,
                waiting: s.waiting,
                event: s.event,
                hidden: s.hidden,
                failed: s.failed,
              })
            : readSessionMeta(s.dir, s.file)
                .then((meta) => (s.account ? { ...meta, account: s.account } : meta))
                .catch(() => null),
        ),
      )
    )
      .filter((s): s is SessionMeta => s !== null)
      .sort((a, b) => b.mtime - a.mtime);

    // Who is HOLDING each row, from one `list-clients` call for the whole list (#1207). The
    // picker used to answer this from the current page's own grid, which is blind to a second
    // browser tab and to a second mulmoterminal process — the two ways a running session got
    // taken over without anything warning first.
    // And what is still RUNNING for each row, which `list-clients` cannot say — it reports only
    // sessions that have a client, and the ones that accumulate have none (#1467). Claude's key is
    // its conversation id (we pass it as `--session-id`), so unlike the other three agents there is
    // no log to consult: the row's own id is the key.
    const [tmuxCounts, running] = await Promise.all([tmuxAttachedCountsAsync(), runningSessionKeys()]);
    res.json({
      cwd,
      sessions: sessions.map((s) => ({ ...s, ...sessionOccupancyOf(s.id, tmuxCounts, running) })),
    });
  } catch (err) {
    console.error("[api] /api/sessions failed:", err);
    res.status(500).json({ error: String(err) });
  }
}

/**
 * Who is HOLDING each row of an agent's own conversation list, so the launcher can refuse one that
 * is open somewhere else — the same field `/api/sessions` puts on a Claude row, answered from one
 * `list-clients` call for the whole list.
 *
 * Two ways a conversation can be held, and the second is why this takes the log:
 *
 * 1. Resumed FROM this list, the session key IS the conversation id (ws-routes hands the id
 *    straight to the spawner), so the id can be asked about directly.
 * 2. Started from a grid cell, the key is one MulmoTerminal minted and only the conversation log
 *    connects the two. Ask about the id alone and a conversation live in another cell reads as
 *    free — and resuming it starts a SECOND agent process on it.
 *
 * grok needs no log for this: we mint its session id, so key and conversation id are the same
 * string and case 1 covers it. It still passes an empty iterable rather than skipping the call, so
 * all three lists answer the question the same way.
 */
async function withAttached<T extends { id: string }>(
  sessions: T[],
  records: Iterable<AgentConversation>,
  running: ReadonlySet<string>,
): Promise<(T & SessionOccupancy & SessionRunning)[]> {
  // `running` comes from the caller's `survivorSnapshot()`, taken BEFORE the caller built its
  // list: the snapshot refreshes the shared conversation logs first and reads the running keys
  // after, so a session another MulmoTerminal process started is in the list, in the holders map
  // and in `running` alike. Taking it here — after the list was built — left the agy list, whose
  // ROWS are drawn from the conversation map, missing such a session entirely (#1534 review).
  const holders = conversationSessionKeys(records);
  const tmuxCounts = await tmuxAttachedCountsAsync();
  return sessions.map((s) => {
    const keys = [s.id, ...(holders.get(s.id) ?? [])];
    return {
      ...s,
      attached: keys.some((key) => sessionAttached(key, tmuxCounts)),
      runningKey: runningKeyOf(keys, running),
    };
  });
}

// codex's own sessions for a workspace (?cwd=, default CLAUDE_CWD), read from ~/.codex rollouts.
//
// This and the two below are what the launcher's "or resume here" list reads when the Agent Picker
// is on something other than Claude (#1417): one list per agent rather than one merged list, so a
// row is always resumed by the agent that wrote it. Claude's own rows come from /api/sessions
// above, which reads ~/.claude/projects and nothing else.
async function codexSessionList(req: Request, res: Response) {
  try {
    const cwd = workspaceForRoute(req.query.cwd, res);
    if (cwd === null) return;
    const running = await survivorSnapshot();
    // Every codex home, newest first across all of them (#2215); one home when no account exists.
    const perHome = await Promise.all(
      agentHomeChoices("codex").map(async ({ accountId, home }) => {
        const rows = await listCodexSessions(codexSessionsUnder(home), cwd, SESSION_LIST_LIMIT);
        return accountId ? rows.map((row) => ({ ...row, account: accountId })) : rows;
      }),
    );
    const sessions = perHome
      .flat()
      .sort((a, b) => b.mtime - a.mtime)
      .slice(0, SESSION_LIST_LIMIT);
    res.json({ cwd, sessions: await withAttached(sessions, codexRollouts.values(), running) });
  } catch (err) {
    console.error("[api] /api/codex/sessions failed:", err);
    res.status(500).json({ error: String(err) });
  }
}

// agy's own conversations for a workspace (?cwd=, default CLAUDE_CWD). Mirrors the codex route
// above, with one difference that is not cosmetic: the cwd comes from OUR log rather than from
// agy, so the answer is empty until that log has been read off disk. codex needs no such wait —
// it re-reads its rollouts on every request.
async function antigravitySessionList(req: Request, res: Response) {
  try {
    const cwd = workspaceForRoute(req.query.cwd, res);
    if (cwd === null) return;
    // BEFORE the list is built, not only before occupancy: the agy rows themselves are drawn from
    // the conversation map (the cwd comes from OUR log), so a mapping another process appended has
    // to be folded in first or the row is missing from this response entirely (#1534 review).
    const running = await survivorSnapshot();
    const sessions = await listAntigravitySessions(antigravityBrainRoot(), antigravityConversations.values(), cwd, SESSION_LIST_LIMIT);
    res.json({ cwd, sessions: await withAttached(sessions, antigravityConversations.values(), running) });
  } catch (err) {
    console.error("[api] /api/antigravity/sessions failed:", err);
    res.status(500).json({ error: String(err) });
  }
}

// grok's own conversations for a workspace (?cwd=, default CLAUDE_CWD). The cheapest of the three:
// ~/.grok/sessions is partitioned by working directory, so there is no date tree to scan and no
// log to consult — the cwd IS the directory name (server/agents/grok/grok-sessions.ts).
async function grokSessionList(req: Request, res: Response) {
  try {
    const cwd = workspaceForRoute(req.query.cwd, res);
    if (cwd === null) return;
    const sessions = await listGrokSessions(grokSessionsRoot(), cwd, SESSION_LIST_LIMIT);
    // No conversation log: grok's session key is the id we minted, which is also the directory
    // name — so `withAttached` finds a holder by the row's own id (see its header).
    res.json({ cwd, sessions: await withAttached(sessions, [], await survivorSnapshot()) });
  } catch (err) {
    console.error("[api] /api/grok/sessions failed:", err);
    res.status(500).json({ error: String(err) });
  }
}

async function museSessionList(req: Request, res: Response) {
  try {
    const cwd = workspaceForRoute(req.query.cwd, res);
    if (cwd === null) return;
    const running = await survivorSnapshot();
    const metas = await listMuseSessionsForCwd(cwd);
    const sorted = [...metas].sort((a, b) => (b.updatedAtUs ?? 0) - (a.updatedAtUs ?? 0));
    const sessions = sorted.slice(0, SESSION_LIST_LIMIT).map((m) => ({
      id: m.id,
      title: m.title || m.id,
      mtime: m.updatedAtUs ? m.updatedAtUs / 1000 : 0,
      model: m.modelId ?? undefined,
    }));
    res.json({ cwd, sessions: await withAttached(sessions, museConversations.values(), running) });
  } catch (err) {
    console.error("[api] /api/muse/sessions failed:", err);
    res.status(500).json({ error: String(err) });
  }
}

type OwnIdSessionRow = { id: string; title: string; mtime: number };

// The listing for an agent whose session id IS ours — copilot's `--session-id`, cursor's
// `--resume <uuid>` — so there is no conversation map to join against, unlike codex/agy/muse: a
// running session is already keyed by the id the list reports.
function ownIdSessionList(route: string, listRows: (cwd: string) => Promise<OwnIdSessionRow[]>) {
  return async (req: Request, res: Response): Promise<void> => {
    try {
      const cwd = workspaceForRoute(req.query.cwd, res);
      if (cwd === null) return;
      const running = await survivorSnapshot();
      res.json({ cwd, sessions: await withAttached(await listRows(cwd), [], running) });
    } catch (err) {
      console.error(`[api] ${route} failed:`, err);
      res.status(500).json({ error: String(err) });
    }
  };
}

const copilotSessionList = ownIdSessionList("/api/copilot/sessions", async (cwd) => {
  const metas = await listCopilotSessionsForCwd(cwd);
  const sorted = [...metas].sort((a, b) => b.mtimeMs - a.mtimeMs);
  return sorted.slice(0, SESSION_LIST_LIMIT).map((m) => ({ id: m.id, title: m.title || m.id, mtime: m.mtimeMs }));
});

const cursorSessionList = ownIdSessionList("/api/cursor/sessions", async (cwd) => {
  // Cursor keeps no index to query, so this is a directory read — asynchronous, and given the
  // limit, because the helper uses it to decide how much I/O to do: every chat is stat'ed to be
  // sorted, but only the rows that will be SHOWN have their title read (cursor-sessions.ts).
  const metas = await listCursorSessionsForCwd(cwd, undefined, SESSION_LIST_LIMIT);
  return metas.map((m) => ({ id: m.id, title: m.title || m.id, mtime: m.mtimeMs }));
});

// Which handler answers each agent's listing. Keyed by the same type as the paths, so the two are
// added together or not at all.
const AGENT_SESSION_LISTS: Record<TerminalAgent, (req: Request, res: Response) => Promise<void>> = {
  claude: sessionList,
  codex: codexSessionList,
  antigravity: antigravitySessionList,
  grok: grokSessionList,
  muse: museSessionList,
  copilot: copilotSessionList,
  cursor: cursorSessionList,
};

async function sessionOccupancy(req: Request, res: Response): Promise<void> {
  const id = req.query.id;
  if (typeof id !== "string" || !SESSION_ID_RE.test(id)) {
    res.status(400).json({ error: "invalid session id" });
    return;
  }
  const [tmuxCounts, running] = await Promise.all([tmuxAttachedCountsAsync(), runningSessionKeys()]);
  res.json({ id, ...sessionOccupancyOf(id, tmuxCounts, running) });
}

export function mountSessionRoutes(app: Express, deps: SessionRouteDeps): void {
  app.get("/api/session/:id", (req, res) => sessionDetail(req, res, deps.freshenRosterTitle));
  app.post("/api/session/:id/memo", (req, res) => setMemo(req, res, deps.publishActivity));
  app.get("/api/activity", activitySnapshot);
  app.get("/api/transcript/timeline", toolTimeline);
  app.get("/api/transcript/prompts", userPrompts);
  app.get("/api/transcript/last-turn", lastTurn);
  app.get("/api/transcript/last-turn-files", lastTurnFiles);
  app.get("/api/transcript/relay", relaySince);
  app.post("/api/transcript/relay-mark", relayMark);
  app.get("/api/transcript/view", (req, res) => transcriptPage(req, res, deps.agentOfSession));
  // The sessions a loading grid should adopt: spawned VISIBLE by the server and never taken by a
  // cell (a scheduled task's chat, one the phone started, one an agent started from another
  // session). Deliberately its own endpoint answering a server-side marker, rather than the grid
  // diffing "all sessions" against its own state: a diff would sweep up ordinary sessions and
  // change what a reload does to a normal cell, which is the one thing this whole line of work
  // must not do.
  //
  // Hidden workers are absent by construction — the mark is only ever set for a visible spawn —
  // and a spec pins that, since "it happens not to be marked" and "it cannot be marked" read the
  // same until someone adds a caller.
  app.get("/api/sessions/unplaced", async (_req, res) => {
    await Promise.all([unplacedSessionsHydrated, placedSessionsHydrated, devTerminalCwdsHydrated]);
    // A reviewer that ended with no terminal here is known only by asking. The others do not wait for tmux.
    if (unplacedSessionRows().some(({ id }) => runsUnopenedOnHost(id))) await heldSessions.look();
    const sessions = unplacedSessionRows().map(({ id, agent, reveal }) => {
      const entry = ptys.get(id);
      // A session whose PTY is gone (the server restarted, tmux ended) is still worth adopting —
      // the cell resumes it from disk. The AGENT comes from the mark rather than the entry for
      // exactly that case: a codex session adopted as claude reconnects on the wrong endpoint, and
      // the entry that would have said so is what is missing (Codex, PR #1189). The live entry
      // still wins when there is one — it is the process actually running.
      return { id, agent: entry?.agent ?? agent, cwd: entry?.cwd ?? rememberedSessionDir(id), reveal };
    });
    res.json({ sessions });
  });
  // Which of these sessions still has something running. The collection pane asks after a dropped
  // pub/sub connection: the `closed` push that retires a chat's tab is not replayed when the socket
  // comes back, and nothing else can answer it — `/api/activity` reports all-false for an id it has
  // never heard of, and `/api/sessions` is scoped to one cwd and capped at the most recent N, so
  // absence from either says nothing about whether a session is alive.
  // Who holds one session and what runs it, the fields a `/api/sessions` row carries, for an id that
  // list may not reach: it is capped at the newest N, so a conversation left open long enough falls
  // off it, and reading "not listed" as "free" took it away from whoever had it (#3343).
  app.get("/api/sessions/occupancy", sessionOccupancy);
  app.get("/api/sessions/live", async (req, res) => {
    const ids = parseActivityIds(req.query.ids, (id) => SESSION_ID_RE.test(id), ACTIVITY_IDS_LIMIT);
    // `asked` is what this answer is ABOUT: the ids left after validation and the cap above. A
    // caller retiring "everything I sent that is not in `live`" would otherwise retire a live
    // session it merely sent too many ids to ask about (Codex, PR #2002).
    // One tmux call for the whole set rather than a `has-session` per id — and NULL when tmux could
    // not answer, which is not the same as "tmux holds nothing". `tmuxAvailable()` is deliberately
    // NOT consulted: it is probed once and cached, so a probe that failed at boot would turn every
    // persisted session into "ended" for the life of the process. Asking outright costs one failed
    // spawn on a host without tmux, and answers indeterminate there (CodeRabbit, PR #2002).
    // AWAITED, not `spawnSync`: this is a request handler, and a hung tmux under `spawnCapture`
    // holds the whole event loop — every other request and every open terminal — until its timeout
    // (Codex, PR #2002).
    res.json(liveSessionAnswer(ids, (id) => ptys.has(id), ids.length > 0 ? await tmuxHeldSessionIdsAsync() : []));
  });
  // The agent conversation listings are mounted FROM the shared map rather than from literals
  // beside it (CodeRabbit on #1449). The map is what the launcher builds its URL from, so a new
  // agent that adds an entry there and no route here would 404 for that agent alone — and the
  // `Record<TerminalAgent, …>` on both sides means neither half can be forgotten.
  for (const agent of TERMINAL_AGENTS) {
    app.get(AGENT_SESSION_LIST_PATHS[agent], AGENT_SESSION_LISTS[agent]);
  }
}
