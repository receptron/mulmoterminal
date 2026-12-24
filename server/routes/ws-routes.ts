// The terminal WebSocket endpoints: /ws (claude), /ws/run (a one-off command), /ws/launch
// (a configured launcher) and /ws/codex. Split from index.ts (#548 step 3e) — the last of
// the terminal machinery, and the composition root that ties the spawners, the connection
// plumbing and the session decisions together.
//
// What index.ts still owns arrives as deps: the http server whose upgrade event these hang
// off, the origin check, the working/waiting flags, and the spawners it built.
import type { IPty } from "node-pty";
import { WebSocketServer, WebSocket } from "ws";
import type { IncomingMessage, Server } from "node:http";
import type { Duplex } from "node:stream";
import { randomUUID } from "node:crypto";
import { messageOf } from "../errors.js";
import { SESSION_ID_RE } from "../config/env.js";
import { getHeaderConfig } from "../config/config-routes.js";
import { buildHeaderContext, loadHeaderConfig } from "../config/header/header-context.js";
import { resolveButtonCommand } from "../config/header/header-resolve.js";
import { resolveScript } from "../files/scripts.js";
import { shellQuoteFor } from "../infra/process/shell-quote.js";
import { tmuxHasSession } from "../infra/process/tmux.js";
import { defaultShellTarget, type LaunchTarget } from "../session/spawn/shell-command.js";
import { launchChoiceFromParams } from "../session/spawn/launch-choice.js";
import { antigravityBrainRoot, antigravityConversationExists } from "../agents/antigravity/antigravity-session.js";
import { grokConversationExists, grokSessionsRoot } from "../agents/grok/grok-session.js";
import { museSessionExistsForCwd } from "../agents/muse/muse-session.js";
import { copilotSessionExistsForCwd } from "../agents/copilot/copilot-sessions.js";
import { cursorSessionExistsForCwd } from "../agents/cursor/cursor-sessions.js";
import { codexRolloutExists } from "../agents/codex/codex-sessions.js";
import {
  antigravityConversations,
  antigravityConversationsHydrated,
  customAgentSessionsHydrated,
  guiGroupRestrictionsHydrated,
  codexRollouts,
  codexRolloutsHydrated,
  museConversations,
  museConversationsHydrated,
  markDevTerminalSession,
  markAttachedSessionPlaced,
  devTerminalCwdsHydrated,
  rememberedSessionDir,
  ptys,
  refreshAntigravityConversations,
} from "../session/registry.js";
import { ptyWouldReattach } from "../session/pty/pty-spawn.js";
import type { EarlyFrames } from "../session/pty/early-frames.js";
import { acceptTerminalConnection, clientStillConnected, refuseUnusableWorkspace, releaseOnClose, type WsUpgradeRequest } from "./ws-accept.js";
// Re-exported so the endpoint guard keeps its long-standing import path (its spec, and any reader
// looking for it where it has always been).
export { settledEntry, startFailureMessageFor, wrongEndpointReason } from "./ws-endpoint-guard.js";
import { claudeStartFailureMessage, settledEntry, startFailureMessageFor } from "./ws-endpoint-guard.js";
import { groupsForDirectoryConfig, registeredGuiMcpGroups } from "../infra/process/gui-mcp-registration.js";
import { TOOL_GROUPS } from "../../common/toolGroups.js";
import type { TerminalSize } from "../../common/terminalSize.js";
import { handleCommandFrame } from "../session/pty/pty-connection.js";
import { closeWithError } from "../session/ws-frames.js";
import { settleCredential } from "../session/credentials/credential-announce.js";
import { sessionExistsOnDisk } from "../session/session-reads.js";
import { claudeDirs } from "../session/session-cwd.js";
import { clearedTranscripts, transcriptIdOf } from "../session/transcript/cleared-transcripts.js";
import { canStartLauncher, isContinuingSession, resolveReattachableId, resolveSession, type SessionResolution } from "../session/list/session-resolve.js";
import type { PtyEntry } from "../session/types.js";
import type {
  SpawnClaudePty,
  SpawnCodexPty,
  SpawnAntigravityPty,
  SpawnGrokPty,
  SpawnMusePty,
  SpawnCopilotPty,
  SpawnCursorPty,
  SpawnCommandPty,
  SpawnLauncherPty,
  ResolveLauncher,
} from "../session/spawn/spawners.js";
import { syncDirectoryMcpForSpawnAsync, type SpawnDirectoryMcpPty } from "../session/spawn/setup/spawn-directory-mcp.js";
import { syncCursorDirectoryMcp } from "../agents/cursor/cursor-mcp.js";
import { terminalWsKind, type TerminalWsKind } from "./terminal-ws-path.js";
import { normalizeAgent, parseIndexParam, parseLaunchRequest, type LaunchRequest } from "./routeParams.js";
import { agentResumeId } from "../agents/agent-resume.js";
import { claimLaunch, worktreeOccupancy } from "../session/credentials/worktree-session-limit.js";
import { foreignTmuxSurvivorReason } from "../session/reaping/survivor-agent-guard.js";
import { worktreeRefusal } from "../../common/worktreeSession.js";
import { ensureWorktreeEnv } from "../config/worktree/worktree-env.js";
import { isCustomAgentId } from "../../common/customAgents.js";
import { codexSessionRoot, resolveClaudeWithAccount, resolveCodexWithAccount } from "../session/session-home.js";
import { claudeCellMcpGroups, codexCellMcpGroups, type HandedGroups } from "../session/spawn/setup/cell-mcp-groups.js";
import { createKeySerializer } from "../infra/async/serialize-per-key.js";
import { closedBeforeTold, connectSession } from "./ws-closed-session.js";
import { reclaimBeforeResolving } from "./ws-psmux-reclaim.js";
import { killPty } from "../session/pty/pty-kill.js";
import { sessionPermissionModesHydrated } from "../session/spawn/agents/session-permission-mode.js";
import { codexSessionGrantsHydrated } from "../session/spawn/agents/codex-session-grants.js";
import { noteUserSession } from "../session/user-sessions.js";
import { workSessionOf } from "../session/work-session.js";

const sessionConnects = createKeySerializer();

export interface WsRouteDeps {
  /** The http servers these endpoints hang their `upgrade` handler off.
   *
   *  Plural because a non-loopback bind gets a SECOND listener on loopback (#1834), and a
   *  terminal has to work on whichever one the browser reached. A single `server` plus an
   *  optional extra would be the same defect the origin predicate's factory exists to avoid:
   *  the caller that forgets the second argument gets the old behaviour silently. */
  servers: readonly Server[];
  /** Only same-machine browser origins may open a terminal socket. */
  isAllowedOrigin: (origin: string | undefined, remoteAddress: string | undefined) => boolean;
  claudeBin: string;
  setWaiting: (id: string, waiting: boolean) => void;
  reattachPty: (entry: PtyEntry, ws: WebSocket, sessionId: string) => PtyEntry;
  handleClientFrame: (entry: PtyEntry, ws: WebSocket, raw: { toString(): string }, sessionId: string) => void;
  handleClientClose: (entry: PtyEntry, ws: WebSocket, sessionId: string) => void;
  spawnClaudePty: SpawnClaudePty;
  spawnCodexPty: SpawnCodexPty;
  spawnAntigravityPty: SpawnAntigravityPty;
  spawnGrokPty: SpawnGrokPty;
  spawnMusePty: SpawnMusePty;
  spawnCopilotPty: SpawnCopilotPty;
  spawnCursorPty: SpawnCursorPty;
  spawnCommandPty: SpawnCommandPty;
  spawnLauncherPty: SpawnLauncherPty;
  resolveLauncher: ResolveLauncher;
  /** The `--mcp-config` payload for a session, built per spawn (see session/spawn/setup/mcp-config.ts). Needed
   *  here, not only in the spawners, because a LAUNCHER chip running claude in the workspace gets
   *  the same GUI MCP a claude cell there does — and its only lever is the command line. */
  mcpConfigJson: (sessionId: string, host?: string) => string;
  /** The fully-qualified GUI tool names such a chip pre-approves — the cell's `--allowedTools`. */
  guiMcpTools: string;
}

// Pick the effective session id for a /ws connection: reattach a same-process live pty,
// resume an on-disk transcript, attach a live tmux session, else a fresh id. The flag
// decision lives in resolveSession (pure/tested); this only gathers the live facts —
// lazily, so a live pty short-circuits the tmux + disk probes.
// The command a launcher runs when spawned fresh — and what the Shell cell in the Agent Picker
// runs, since it carries no launcher index. On a tmux reattach it's ignored (tmux new-session -A
// attaches the running program), so a surviving session with no resolvable launcher index still
// reattaches via this harmless fallback.
const DEFAULT_LAUNCH_TARGET = defaultShellTarget(process.platform, process.env);

function resolveClaudeSession(requested: string | null, cwd: string): SessionResolution {
  const hasLivePty = !!requested && ptys.has(requested);
  const tmuxAlive = !hasLivePty && !!requested && tmuxHasSession(requested);
  const onDisk = !hasLivePty && !!requested && sessionExistsOnDisk(requested, cwd);
  // Whether that transcript is the frozen pre-`/clear` one. The mark is hydrated from disk at boot,
  // so it answers across the restart this decision is usually made after (#2013).
  const cleared = !hasLivePty && !!requested && clearedTranscripts.has(requested);
  // The mark's successor, or the conversation a still-empty fork left (#3860).
  const successor = cleared && requested ? transcriptIdOf(requested) : null;
  const successorOnDisk = successor && sessionExistsOnDisk(successor, cwd) ? successor : null;
  return resolveSession(requested, { hasLivePty, tmuxAlive, onDisk, cleared, successorOnDisk }, randomUUID);
}

// The params every terminal WebSocket reads: the request URL, the validated
// session id, and the resolved cwd. A non-UUID session id is treated as "no
// session" — it could otherwise smuggle path/flag fragments into
// sessionExistsOnDisk / --resume — and cwd (?cwd=<abs>) falls back to CLAUDE_CWD.
/**
 * Where a session actually runs, for the value that gets REMEMBERED (#1021).
 *
 * A reattach often carries no `?cwd=` — and `resolveWorkspace` answers the default workspace when
 * it is missing, so trusting the request would record CLAUDE_CWD for a session running somewhere
 * else entirely, and the phone would later show that directory's PR (found by Codex review). The
 * live PTY knows where claude really is; the request only decides where a NEW one will spawn.
 * Same rule the `session` message already follows when it reports the cwd back to the browser.
 */
export function effectiveSessionCwd(liveCwd: string | undefined, requestCwd: string): string {
  return liveCwd ?? requestCwd;
}

// Put the browser's geometry on the pty the moment it exists. A pty is created at the server's
// default and learns the real size from the first `resize` frame — a SEPARATE message, which has to
// survive the spawn to be heard at all (#1178). Applying the URL's size here means the program
// inside never draws a frame at a size nobody asked for, and a lost first frame costs nothing.
// A reattach gets it too: the browser's current size is what that session should be at.
function applyClientSize(term: IPty, size: TerminalSize | null, tag: string, sessionId: string): void {
  if (!size) return;
  try {
    term.resize(size.cols, size.rows);
  } catch (err) {
    // e.g. the pty exited between the spawn and here — the resize frame will retry it.
    console.warn(`[ws/${tag}] ${sessionId}: initial resize dropped: ${messageOf(err)}`);
  }
}

/**
 * Refuse a FRESH agent session in a worktree that already has one (#1207).
 *
 * Only a fresh one: reattaching or resuming a session that already exists is the whole point of
 * the rule, not a violation of it. The refusal has to happen before the browser is told a session
 * id, or a cell adopts an id for a terminal that is about to be closed under it.
 *
 * "Fresh" is read off the id the resolver settled on rather than re-listing the ways a session can
 * continue: every resolver here keeps the REQUESTED id exactly when something can serve it (a live
 * pty, a surviving tmux session, a transcript or rollout to resume) and mints a new one otherwise.
 * Codex caught the first version spelling that list out per call site and omitting tmux-only
 * liveness — which reads a reconnect after a server restart as a brand-new session (#1208).
 */
async function refuseSecondWorktreeSession(
  ws: WebSocket,
  kind: TerminalWsKind,
  cwd: string,
  session: { requested: string | null; sessionId: string },
): Promise<boolean> {
  if (isContinuingSession(session.requested, session.sessionId)) return false;
  // Claimed BEFORE the occupancy read, which is asynchronous: two launches aimed at one worktree
  // would otherwise both read it as free and both spawn (#1208, found by Codex). The claim is
  // dropped with the socket, which covers every early return below as well as a client that leaves
  // mid-check; a claim held past the spawn costs nothing, since the pty then occupies the worktree
  // on its own account.
  // The socket may have closed during an earlier await; its claim is then released at once, and the
  // connect stops at its clientStillConnected check.
  const claim = claimLaunch(cwd);
  releaseOnClose(ws, claim.release);
  const { isWorktree, session: occupied } = await worktreeOccupancy(cwd);
  if (!isWorktree) return false;
  const reason = worktreeRefusal(occupied, claim.contended);
  if (!reason) return false;
  console.warn(`[ws/${kind}] refusing a second session in ${cwd} — ${reason}`);
  closeWithError(ws, reason);
  return true;
}

/**
 * Everything an agent endpoint does between resolving its session and spawning it, in the order
 * the four of them (claude, launch, codex, antigravity) already ran it in.
 *
 * The order is the fragile part: the survivor-identity refusal and the worktree refusal have to
 * happen BEFORE the browser is told a session id (#1537, #1207), and the dev-terminal mark has to
 * be recorded on every attach — new, resumed or reattached — which is what makes this the single
 * choke point for the chat sidebar's exclusion list (see devTerminalSessions).
 *
 * Returns false when the socket was refused and closed: the caller must return without spawning.
 */
export async function admitAgentSession(
  ws: WebSocket,
  kind: TerminalWsKind,
  session: {
    requested: string | null;
    sessionId: string;
    live: PtyEntry | undefined;
    cwd: string;
    /** A grid cell rather than the single view: keep it out of the chat sidebar. */
    devTerminal: boolean;
    /** False for a launcher, which runs a command rather than an agent session and so is free of
     *  the one-session-per-worktree rule. Every agent path leaves it at the default. */
    worktreeLimited?: boolean;
    /** What the socket has sent since it was accepted (acceptTerminalSocket); dropped on a refusal. */
    early: EarlyFrames;
  },
): Promise<boolean> {
  const { requested, sessionId, live, cwd, devTerminal, worktreeLimited = true, early } = session;
  // A live entry is already agent-checked by settledEntry (wrongEndpointReason); a tmux-only
  // survivor — a reconnect after a server restart — has no entry to check, and `tmux
  // new-session -A` would attach whatever runs in the pane under THIS endpoint's identity.
  // Refused before the browser is told an id, and loudly for settledEntry's reason: the
  // mismatch is a persisted-state defect the user has to act on, and a plain close would
  // just retry it forever (#1537).
  if (!live) {
    const foreign = await foreignTmuxSurvivorReason(kind, sessionId);
    if (foreign) {
      console.warn(`[ws/${kind}] refusing ${sessionId} — ${foreign}`);
      closeWithError(ws, `${foreign} — open it from its own agent's cell.`);
      early.discard();
      return false;
    }
  }
  if (worktreeLimited && (await refuseSecondWorktreeSession(ws, kind, cwd, { requested, sessionId }))) {
    early.discard();
    return false;
  }
  if (closedBeforeTold(ws, sessionId, early)) return false;
  if (devTerminal) markDevTerminalSession(sessionId, effectiveSessionCwd(live?.cwd, cwd));
  markAttachedSessionPlaced(sessionId, requested);
  // Not one that takes the place of a session that is gone: the browser asks for that by itself, whoever opened the first.
  if (requested === null) noteUserSession(sessionId);
  // The EFFECTIVE cwd, not this request's: on a reattach the live PTY's own directory is where the
  // agent really runs, and the request's `?cwd=` is ignored by everything downstream.
  announceSession(ws, sessionId, live?.cwd ?? cwd);
  return true;
}

async function resolveButtonRun(url: URL, cwd: string): Promise<{ command: string; cwd: string } | null> {
  const buttonId = url.searchParams.get("buttonId");
  if (!buttonId) return null;
  const sessionRaw = url.searchParams.get("session");
  const session = sessionRaw && SESSION_ID_RE.test(sessionRaw) ? sessionRaw : null;
  const agent = normalizeAgent(url.searchParams.get("agent"));
  const config = loadHeaderConfig(cwd, getHeaderConfig());
  const context = await buildHeaderContext(cwd, { session, agent, model: url.searchParams.get("model") });
  const command = resolveButtonCommand(config, context, buttonId, shellQuoteFor(process.platform));
  return command ? { command, cwd } : null;
}

async function resolveRunTarget(url: URL, cwd: string): Promise<{ command: string; cwd: string } | null> {
  const byButton = await resolveButtonRun(url, cwd);
  if (byButton) return byButton;
  return resolveScript(cwd, parseIndexParam(url.searchParams.get("index")));
}

// A terminal socket is a raw EventEmitter: an unhandled 'error' (a client whose network
// drops mid-session emits ECONNRESET/EPIPE) is re-thrown by the ws library and would crash
// the whole backend — disconnecting EVERY terminal, not just this one, and leaving the Vite
// dev proxy to flood the console with ECONNREFUSED. Attach a no-op-but-logging listener
// before the connection handler runs so one dropped client stays one dropped client. Wired
// at the single handleUpgrade choke point, so it covers claude/run/launch/codex alike.
export function attachSocketErrorLogger(ws: Pick<WebSocket, "on">, kind: TerminalWsKind): void {
  ws.on("error", (err) => console.warn(`[ws] socket error (${kind}): ${messageOf(err)}`));
}

/** Reserve the directory's per-tree PORT / DB_NAME (#1367), for a connection that is about to
 *  SPAWN. Awaited here because the spawners are synchronous and only read what is already
 *  reserved — a path that skips this starts a terminal without the project's values.
 *
 *  Skipped on a reattach, and not merely as an optimisation: no process starts, so nothing would
 *  read the values, and `cwd` on a reattach is the least trustworthy thing in the request — it is
 *  often absent and then falls back to the default workspace (see effectiveSessionCwd). Reserving
 *  from it would hand a slot to a directory nobody is launching in. Same "only for a spawn" shape
 *  the GUI-tool-group lookup below already has, for the same reason. (Codex review on #1367.)
 *
 *  BOTH kinds of reattach, which is why this asks ptyWouldReattach rather than testing `live`:
 *  `live` is only a same-process pty, and a session that survived a server restart is picked up
 *  from tmux with `live === undefined` — the case a `!live` test reads as a fresh spawn. It is the
 *  same predicate ptySpawn itself will apply, given the same id, so the two cannot disagree.
 *
 *  `session: null` is an ephemeral terminal (/ws/run): no session identity, no tmux, so it always
 *  spawns.
 */
export async function reserveWorktreeEnvForSpawn(cwd: string, session: { id: string; live: PtyEntry | undefined } | null): Promise<void> {
  if (session && (session.live || ptyWouldReattach(session.id, true))) return;
  await ensureWorktreeEnv(cwd);
}

async function startRunTerminal(deps: WsRouteDeps, ws: WebSocket, req: WsUpgradeRequest): Promise<void> {
  // No session to reattach: /ws/run is ephemeral, so an unusable directory is always a refusal.
  const { url, cwd, unusable, size, early } = acceptTerminalConnection(ws, req);
  if (refuseUnusableWorkspace(ws, "run", unusable, null)) return early.discard();
  const resolved = await resolveRunTarget(url, cwd);
  if (!resolved) {
    early.discard();
    return closeWithError(ws, "Command not found — check your config / script.json.");
  }
  // Against `resolved.cwd`, not the URL's: a header button's command can resolve a different
  // directory, and the pty gets that one. /ws/run never reattaches, so it always reserves.
  await reserveWorktreeEnvForSpawn(resolved.cwd, null);
  beginRunTerminal(deps, ws, resolved, { size, early });
}

// Spawn the ephemeral Run PTY and wire its lifecycle. resolveRunTarget above can await a git
// subprocess (buildHeaderContext for a button command), and the viewer can leave during that
// window — before any close handler is wired. Spawning then leaks a PTY nobody reaps (/ws/run
// is ephemeral: no reattach, no reap/grace, so its only kill is the close handler below). Bail
// if the socket has since closed — the same guard the agent handlers apply after their
// admission awaits (clientStillConnected).
/** What the accept handed the command endpoint: the URL's geometry, and the frames buffered since. */
type RunAcceptance = { size?: TerminalSize | null; early?: EarlyFrames | null };
export function beginRunTerminal(deps: WsRouteDeps, ws: WebSocket, resolved: { command: string; cwd: string }, accepted: RunAcceptance = {}): void {
  const { size = null, early = null } = accepted;
  if (ws.readyState !== ws.OPEN) return early?.discard();
  let term: IPty;
  try {
    term = deps.spawnCommandPty(resolved.command, resolved.cwd, ws);
  } catch (err) {
    console.error(`[ws/run] failed to start command: ${messageOf(err)}`);
    early?.discard();
    return closeWithError(ws, `Failed to start the command: ${messageOf(err)}`);
  }
  applyClientSize(term, size, "run", "command");
  // The same order startAndWire keeps: the real listener first, then the replay into it.
  const deliver = (raw: { toString(): string }) => handleCommandFrame(term, raw);
  ws.on("message", deliver);
  early?.release(deliver);
  // Ephemeral: no reattach/grace window — the viewer is gone, so end the process, escalating to
  // SIGKILL if it ignores SIGHUP (#2401). The GROUP, because the command runs under `$SHELL -c`
  // and what it started there is what the user asked to run.
  ws.on("close", () => killPty(term, { label: "command cell", scope: "group" }));
}

/** What is still RUNNING under a requested id — the two facts every reattachable endpoint starts
 *  from, gathered in one place because they are asked in a fixed order and one of them costs a
 *  subprocess: `tmuxHasSession` shells out, so a same-process pty must short-circuit it.
 *
 *  `hasLivePty` is `!!live` rather than a separate `ptys.has`, which is what it always meant —
 *  the map holds no undefined entries — and saying it once removes the chance of the two answers
 *  parting company. */
function liveSessionFacts(requested: string | null): { hasLivePty: boolean; live: PtyEntry | undefined; tmuxAlive: boolean } {
  const live = requested ? ptys.get(requested) : undefined;
  const tmuxAlive = !live && !!requested && tmuxHasSession(requested);
  return { hasLivePty: !!live, live, tmuxAlive };
}

/** The session a self-identifying agent connects as: the id it will run under, the same-process
 *  pty to reattach if there is one, and the conversation to resume if there is one. */
interface ResumableSession {
  sessionId: string;
  live: PtyEntry | undefined;
  resumeConversationId: string | null;
}

/** The session a self-identifying agent (codex, antigravity, grok) connects as.
 *
 *  All three mint their OWN conversation id and tell nobody, so the id the browser holds is a key
 *  this server minted and the conversation behind it has to be looked up. What differs between
 *  them is only that lookup — a map on disk, a probe, or both — so it arrives as `resumeIdFor`
 *  and everything around it is decided here.
 *
 *  claude is deliberately not one of these: it takes `--session-id`, so its id IS the
 *  conversation's and resolveClaudeSession answers a different question (resume from disk).
 */
function resolveResumableSession(
  requested: string | null,
  resumeIdFor: (facts: { hasLivePty: boolean; tmuxAlive: boolean }) => string | null,
): ResumableSession {
  const { hasLivePty, live, tmuxAlive } = liveSessionFacts(requested);
  const resumeConversationId = resumeIdFor({ hasLivePty, tmuxAlive });
  const { sessionId } = resolveReattachableId(requested, { hasLivePty, tmuxAlive, canResume: !!resumeConversationId }, randomUUID);
  return { sessionId, live, resumeConversationId };
}

// Reattach a same-process live PTY, else spawn a launcher (which itself reattaches a
// surviving tmux session or creates one). `command` is the resolved launcher command,
// or the fallback for a tmux reattach with no launcher index.
function startLaunchEntry(deps: WsRouteDeps, sessionId: string, ws: WebSocket, live: PtyEntry | undefined, target: LaunchTarget, cwd: string): PtyEntry {
  if (live) return deps.reattachPty(live, ws, sessionId);
  return deps.spawnLauncherPty(sessionId, ws, target, cwd);
}

// Resolve a launcher ws request to a session: reattach a live pty / surviving tmux
// session (id kept, running program picked up via `tmux new-session -A`, command ignored),
// or a fresh spawn of the launcher asked for. Returns null when there's nothing to
// reattach AND it isn't a configured launcher.
function resolveLaunchSession(
  deps: WsRouteDeps,
  requested: string | null,
  asked: LaunchRequest,
): { sessionId: string; live: PtyEntry | undefined; target: LaunchTarget } | null {
  const { hasLivePty, live, tmuxAlive } = liveSessionFacts(requested);
  // A live PTY / surviving tmux session reattaches regardless of the launcher; only a fresh
  // spawn needs the launcher resolved (the pty already IS the chosen program on reattach).
  const launcher = live || tmuxAlive ? null : deps.resolveLauncher(asked.index, asked.label);
  if (!canStartLauncher({ hasLivePty, tmuxAlive, hasLauncher: !!launcher, isShell: asked.shell })) return null;
  const { sessionId } = resolveReattachableId(requested, { hasLivePty, tmuxAlive, canResume: false }, randomUUID);
  return { sessionId, live, target: launcher ? { kind: "command", command: launcher.command } : DEFAULT_LAUNCH_TARGET };
}

// codex is a first-class agent like claude, but it mints its own session id (no --session-id),
// so the browser-facing id is a mulmoterminal-minted key; we discover codex's real rollout id
// after spawn and resume it with `codex resume <id>` once the live PTY is gone. Reattach a live
// pty / surviving tmux session (running codex picked up, no resume); else cold-resume a known
// rollout id; else a fresh session (a new minted key).
function resolveCodexSession(requested: string | null): { sessionId: string; live: PtyEntry | undefined; resumeRolloutId: string | null } {
  const { sessionId, live, resumeConversationId } = resolveResumableSession(requested, (facts) =>
    agentResumeId(requested, {
      ...facts,
      mappedId: requested ? codexRollouts.get(requested)?.conversationId : null,
      conversationExists: () => !!requested && codexRolloutExists(codexSessionRoot(requested), requested),
    }),
  );
  // "rollout" is codex's own word for the conversation file it resumes from — kept at this
  // boundary, since everything downstream of here is codex-specific and reads better in it.
  return { sessionId, live, resumeRolloutId: resumeConversationId };
}

// Grouped rather than eight positional arguments: what this needs is a session to (re)attach,
// a directory, and the GUI-tool decision — the last of which is now two values that only make
// sense together (attach everything, or exactly these groups).
interface CodexStart {
  sessionId: string;
  live: PtyEntry | undefined;
  resumeRolloutId: string | null;
  cwd: string;
  attachGuiMcp: boolean;
  handed: HandedGroups;
}

function startCodexEntry(deps: WsRouteDeps, ws: WebSocket, start: CodexStart): PtyEntry {
  const { sessionId, live, resumeRolloutId, cwd, attachGuiMcp, handed } = start;
  if (live) return deps.reattachPty(live, ws, sessionId);
  return deps.spawnCodexPty(sessionId, ws, resumeRolloutId, cwd, attachGuiMcp, { mcpGroups: handed.groups, alwaysOnOnly: handed.alwaysOnOnly }); // interactive: no seed
}

export async function handleClaudeConnection(deps: WsRouteDeps, ws: WebSocket, req: WsUpgradeRequest) {
  // ?session=<id> resumes an existing conversation; absent => fresh session. For
  // new sessions we generate the id ourselves (--session-id) so the server always
  // knows the current session's id, even before any file exists.
  const { url, requested, cwd, unusable, size, early } = acceptTerminalConnection(ws, req);
  const reclaim = reclaimBeforeResolving(ws, "claude", requested, early);
  if (reclaim && !(await reclaim)) return;
  if (refuseUnusableWorkspace(ws, "claude", unusable, requested)) return early.discard();
  // A bad id is never silently reused — closing the socket without a replacement
  // makes the client auto-reconnect with the same bad id forever, so we warn and
  // fall through to mint a fresh session, then tell the browser the new id.
  const rawSession = url.searchParams.get("session");
  if (rawSession && !requested) console.warn(`[ws] ignoring non-UUID session id: ${JSON.stringify(rawSession)} — starting fresh`);

  // ?gui=0 (the grid's dev terminals) spawns claude WITHOUT the GUI plugin MCP, so its GUI tools
  // come from whatever the directory registered. Absent (the single view) attaches ours on the
  // all-tools url. Either way the user's + project's MCP servers load — that is not what this
  // switch decides, and welding it to one was #1338 / #1385.
  const attachGuiMcp = url.searchParams.get("gui") !== "0";

  // ?provider=/?model= — what the launch form picked for THIS session (#584). It replaces
  // the directory's default; absent (the usual case) leaves that default alone. Ignored on
  // a reattach, where no spawn happens and the running session keeps what it started with.
  const launch = launchChoiceFromParams(url.searchParams);

  // ?customAgent=<id> — the Agent Picker chose one of the user's OWN ways of starting Claude Code
  // (#1414). Only the id travels: the configured list is the allowlist and it is resolved at spawn
  // (see spawnClaudePty), so the browser can never name a program that is not in the config. A
  // malformed id is dropped here rather than passed on, which starts plain claude — the same thing
  // an entry the user has since deleted does.
  const customAgentParam = url.searchParams.get("customAgent");
  const customAgentId = isCustomAgentId(customAgentParam) ? customAgentParam : undefined;

  // Decide the effective session id BEFORE telling the browser. A requested id
  // is honored only if it can actually be served: a live pty (reattach) or an
  // on-disk transcript (`--resume`). A requested id that's neither — e.g. a cell
  // reloading an idle session claude never persisted — can't be reused: claude
  // exits with "session id already in use" if we retry `--session-id <same>`.
  // So mint a fresh id; the browser adopts it from this `session` message and
  // re-persists, so the reload just reopens a working terminal seamlessly.
  // Before resolving, not after: which custom agent a session was started on lives on disk, and a
  // resume that arrives while the log is still being read would see an empty map and continue the
  // conversation on plain claude — a different model, mid-thread. Same guard the antigravity
  // conversation map takes, for the same restart case.
  // And which GUI tool groups it was limited to (#3033) and the permission mode it was started in
  // (#3334), read by the spawn: a resume that ran ahead of either log would hand a restricted session
  // its directory's whole registration, or bring a Library promotion back out of plan mode.
  await Promise.all([customAgentSessionsHydrated, guiGroupRestrictionsHydrated, sessionPermissionModesHydrated]);
  // Before all that asks for a transcript, and before the admission records it: a reconnect that names no directory keeps
  // the one a session in tmux has.
  const { startedIn, dir } = await claudeDirs(requested, cwd, (id) => !url.searchParams.get("cwd") && ptyWouldReattach(id, true));
  // The account, before resolving too: resolving asks whether the transcript exists, and a session
  // started on a second login has it in THAT home. A requested session runs wherever its transcript
  // already is; only a newly minted one takes the picked account.
  const { resume, sessionId } = await resolveClaudeWithAccount(requested, url.searchParams, dir, () => resolveClaudeSession(requested, dir));
  // Everything from the `live` read to the wiring runs in this id's own turn (#1533): the awaits
  // below are the window in which a competing connect used to double-spawn, and the reap timer
  // used to kill the entry this handler was still holding.
  await sessionConnects(sessionId, async () => {
    // By SESSION id, not resolve-time reattachId: a queued reconnect to a transcript-only session
    // resolved with nothing to reattach, but by its turn the first reconnect's spawn is in `ptys`
    // under this very id — gating on the stale reattachId admitted with `live` absent and announced
    // (and recorded) the request/default cwd instead of the running terminal's (review on #1534).
    const live = ptys.get(sessionId);
    await reserveWorktreeEnvForSpawn(dir, { id: sessionId, live });
    if (!(await admitAgentSession(ws, "claude", { requested, sessionId, live, cwd: dir, devTerminal: !attachGuiMcp, early }))) return;

    // A project cell is handed the always-on groups, and on a second login its directory's too (cell-mcp-groups.ts).
    const { groups: directoryMcpGroups, alwaysOnOnly } = await claudeCellMcpGroups(sessionId, dir, attachGuiMcp, !!live);
    // Every other agent endpoint asks this after its admission awaits; claude was the one that
    // did not (#1536), so a client that left mid-admission still got a pty — spawned after the
    // socket's close event, so the close handler startAndWire installs never fires for it.
    if (!clientStillConnected(ws, "claude", sessionId, early)) return;

    const settled = settledEntry(ws, "claude", sessionId, !!live, early);
    if (!settled) return;
    startAndWire(deps, ws, { id: sessionId, tag: "claude", early, startFailureMessage: claudeStartFailureMessage, size }, () => {
      settleCredential(requested, sessionId, !!settled.entry, ws);
      const entry = settled.entry
        ? deps.reattachPty(settled.entry, ws, sessionId)
        : deps.spawnClaudePty(sessionId, resume, ws, { cwd: dir, startedIn, attachGuiMcp, launch, customAgentId, directoryMcpGroups, alwaysOnOnly });
      // Single view (gui) = the attached session IS the actively-viewed pane, so mark it
      // read. A grid dev-terminal cell (gui=0) is only "viewed" once focused/zoomed (the
      // client then sends a `view` frame), so it stays inactive here and can surface
      // blocked/done while the user is on another cell or page.
      entry.active = attachGuiMcp;
      if (entry.active) deps.setWaiting(sessionId, false);
      return entry;
    });
  });
}

// Command terminal: resolve the command SERVER-SIDE (the browser never sends a raw command) and run it
// in an ephemeral PTY. `?index=<n>&cwd=<dir>` runs <dir>/script.json[n]; `?buttonId=<id>&cwd&session&
// agent&model` runs a header run:"shell" button, re-resolved from config against the session context with
// shell-escaped ${vars}. When the socket closes, the process is killed.
function handleRunConnection(deps: WsRouteDeps, ws: WebSocket, req: WsUpgradeRequest) {
  void startRunTerminal(deps, ws, req);
}

// Start the pty for a resolved session, then hand the socket to it — or fail the socket cleanly.
//
// One function for both agents because the ORDER is the fragile part, not the lines: the buffered
// early frames may only be replayed once the real message listener is installed, or a frame that
// lands mid-replay overtakes the ones before it (see early-frames.ts). Inlined, that rule was
// written as a comment on the codex path and nowhere on the launch path.
//
// `start` throwing is the spawn refusing — a missing CLI, a directory that vanished. The buffer is
// dropped rather than replayed: there is no pty to replay it into, and the socket is closing.
// `startFailureMessage` takes the error rather than being a fixed string, because what the user
// needs to read differs by cause: a pre-spawn diagnosis is already a sentence (#1063), anything
// else needs naming.
export function startAndWire(
  deps: Pick<WsRouteDeps, "handleClientFrame" | "handleClientClose">,
  ws: WebSocket,
  session: {
    id: string;
    tag: string;
    early: EarlyFrames;
    startFailureMessage: (err: unknown) => string;
    /** The browser's own geometry, off the connect URL. */
    size?: TerminalSize | null;
  },
  start: () => PtyEntry,
): void {
  let entry: PtyEntry;
  try {
    entry = start();
  } catch (err) {
    console.error(`[ws/${session.tag}] failed to start ${session.id}: ${messageOf(err)}`);
    session.early.discard();
    return closeWithError(ws, session.startFailureMessage(err));
  }
  applyClientSize(entry.term, session.size ?? null, session.tag, session.id);
  const deliver = (raw: { toString(): string }) => deps.handleClientFrame(entry, ws, raw, session.id);
  ws.on("message", deliver);
  ws.on("close", () => deps.handleClientClose(entry, ws, session.id));
  session.early.release(deliver);
}

// Tell the browser which session this is. What it sends meanwhile is already being collected —
// since the socket was accepted, not since here (acceptTerminalSocket).
function announceSession(ws: WebSocket, sessionId: string, cwd: string): void {
  ws.send(JSON.stringify({ type: "session", id: sessionId, cwd }));
}

// False when the client left during those reads — the caller must return WITHOUT spawning. A spawn
// for a socket that has already closed leaks a pty nobody reaps, because the close handlers are not
// installed until startAndWire.
// Launcher terminal (?launcher=<index>&label=<JSON string>&cwd=<dir>, ?session=<id> to reattach): run a
// configured launch command as a persistent, reattachable PTY. Reuses the /ws session
// lifecycle (reattach + reap grace + handleClientClose) but with no hooks/transcript,
// and is marked a dev-terminal session so it stays out of the chat sidebar.
async function handleLaunchConnection(deps: WsRouteDeps, ws: WebSocket, req: WsUpgradeRequest) {
  const { url, requested, cwd, unusable, size, early } = acceptTerminalConnection(ws, req);
  const reclaim = reclaimBeforeResolving(ws, "launch", requested, early);
  if (reclaim && !(await reclaim)) return;
  if (refuseUnusableWorkspace(ws, "launch", unusable, requested)) return early.discard();

  const resolved = resolveLaunchSession(deps, requested, parseLaunchRequest(url.searchParams));
  if (!resolved) {
    early.discard();
    return closeWithError(ws, "Launcher not found: it may have been renamed or removed. Reload the page, or check Settings → Launch commands.");
  }
  const { sessionId, live: resolvedLive, target } = resolved;
  // Never worktree-limited. The rule is one AGENT SESSION per worktree, and a launcher is not one:
  // it is a command line this app does not read. It used to read it — a command starting with the
  // word `codex` was held to the limit (#1207, #1208) — but that is a guess about someone else's
  // text, and the guess cuts both ways: it also refused `codex-review-notes.sh`. A worktree is
  // exactly where someone wants `yarn dev` or `lazygit` open beside the agent.
  //
  // The hole this leaves is real and deliberate: a chip whose command is `codex` can start a second
  // agent in a worktree the Agent Picker has already occupied. Nothing on the launcher side can
  // close it without guessing again.
  await sessionConnects(sessionId, async () => {
    // The entry as it stands once THIS turn holds the id (review on #1534): a queued reconnect
    // resolved before the first connect's spawn had registered, and admitting with that stale
    // snapshot announced — and persisted — the request/default cwd instead of the live terminal's
    // own. The corpse fallback keeps the reaped-mid-admission case on settledEntry's close path.
    const live = ptys.get(sessionId) ?? resolvedLive;
    await reserveWorktreeEnvForSpawn(cwd, { id: sessionId, live });
    if (!(await admitAgentSession(ws, "launch", { requested, sessionId, live, cwd, devTerminal: true, worktreeLimited: false, early }))) return;

    if (!clientStillConnected(ws, "launch", sessionId, early)) return;

    // The command runs VERBATIM. A launcher is the user's own command line and nothing else, so
    // nothing is inserted into it — no flags, no MCP, whatever program the line happens to name.
    //
    // It did once: a chip whose command was `claude` or `codex` was rewritten to carry the GUI MCP,
    // for parity with the same agent started from the Agent Picker (#1040, #1358). That parity is
    // deliberately gone. A chip is a command, the Agent Picker is a session — conflating the two is
    // what made the two controls impossible to tell apart, and a chip that silently runs something
    // other than what it says is the wrong half of the pair to keep. A chip that wants GUI tools
    // now asks for them the way any other command would: in the flags the user writes.
    //
    // Consequence, stated so it is not rediscovered as a bug: a `codex` chip has no Canvas, and a
    // `claude` chip reads only its directory's own MCP config.
    //
    // A launcher runs the user's own command line, so there is no binary pre-flight — but its cwd
    // is checked like every other spawn's, and that refusal is already a sentence.
    const startFailureMessage = startFailureMessageFor("the launch command");
    const settled = settledEntry(ws, "launch", sessionId, !!live, early);
    if (!settled) return;
    startAndWire(deps, ws, { id: sessionId, tag: "launch", early, startFailureMessage, size }, () =>
      startLaunchEntry(deps, sessionId, ws, settled.entry, target, cwd),
    );
  });
}

// codex terminal (?cwd=<dir>, ?session=<id> to reattach/resume). ?gui=0 (grid dev terminal) runs
// codex without the GUI MCP and keeps it out of the sidebar; absent (single view) attaches the GUI
// MCP so codex drives the GUI panel like claude.
export async function handleCodexConnection(deps: WsRouteDeps, ws: WebSocket, req: WsUpgradeRequest) {
  const { url, requested, cwd, unusable, size, early } = acceptTerminalConnection(ws, req);
  const reclaim = reclaimBeforeResolving(ws, "codex", requested, early);
  if (reclaim && !(await reclaim)) return;
  if (refuseUnusableWorkspace(ws, "codex", unusable, requested)) return early.discard();
  const attachGuiMcp = url.searchParams.get("gui") !== "0";

  // Before resolving, not after: the mapping this reads lives on disk, and a reconnect that
  // arrives while the log is still being read would see an empty map and decline to resume a
  // rollout that is right there — which is the restart case this exists for.
  // And the GUI tool restriction (#3033), for the claude handler's reason: the spawn reads it, and a
  // resume that ran ahead of the log would be handed every tool and claim them. And the sandbox
  // grants a server-started codex was spawned with (#3464), or its resume comes back without them.
  // And the remembered session directories, which admitInSessionDir reads.
  await Promise.all([codexRolloutsHydrated, guiGroupRestrictionsHydrated, codexSessionGrantsHydrated, devTerminalCwdsHydrated]);
  // A list names a stopped conversation by its rollout, and an implementer's is followed by the session it was started as.
  const wanted = await workSessionOf(requested);
  // Same order and rule as the claude handler: bind where an existing rollout is, and give only a
  // newly minted key the picked account.
  const rolloutOf = (key: string) => codexRollouts.get(key)?.conversationId ?? key;
  const resolved = await resolveCodexWithAccount(wanted, url.searchParams, rolloutOf, () => resolveCodexSession(wanted));
  const { sessionId, live: resolvedLive, resumeRolloutId } = resolved;
  await sessionConnects(sessionId, async () => {
    // In the session's own directory, not the request's: see admitInSessionDir (#4076).
    const admitted = await admitInSessionDir(ws, "codex", { requested: wanted, sessionId, resolvedLive, cwd, devTerminal: !attachGuiMcp }, early);
    if (!admitted) return;
    const { live, sessionDir } = admitted;

    // A grid cell's GUI tools are whatever its DIRECTORY registered — the same switches claude's
    // cells read, in the same file. claude picks them up itself; codex is handed resolved URLs at
    // spawn, so the answer has to be read here, before the pty exists. Not for a live reattach,
    // which keeps the tools its running process was started with.
    //
    // Against the SESSION's own directory rather than the request's (#1536) — the same shape the
    // directory-MCP handler took for #1514: `live` is absent for a tmux-only reattach as well as
    // for a spawn — a reconnect after a server restart — and such a reconnect often carries no
    // `?cwd=` at all, which resolves to the DEFAULT workspace. On a real reattach the argv this
    // builds is discarded by `tmux new-session -A`; it is still read rather than skipped on a
    // ptyWouldReattach probe, because the tmux session can die between that probe and the spawn's
    // own — and the fresh codex that fallback starts must not come up with no GUI tools at all
    // (CodeRabbit on #1538).
    const handed = await codexCellMcpGroups(sessionDir, attachGuiMcp, !!live);
    if (!clientStillConnected(ws, "codex", sessionId, early)) return;

    const settled = settledEntry(ws, "codex", sessionId, !!live, early);
    if (!settled) return;
    startAndWire(deps, ws, { id: sessionId, tag: "codex", early, startFailureMessage: startFailureMessageFor("codex"), size }, () =>
      startCodexEntry(deps, ws, { sessionId, live: settled.entry, resumeRolloutId, cwd: sessionDir, attachGuiMcp, handed }),
    );
  });
}

// Which copilot session a connection resumes. The shortest of these, because `--session-id` both
// mints and resumes (server/agents/copilot/copilot-args.ts): the requested key IS copilot's own id, so
// there is no second id to look up and no map to hydrate first. The existence probe is what stops a
// stale key from being handed to a fresh spawn under an old session's name — the same guard grok's
// resolver states at length, for the same reason.
export async function resolveCopilotSession(requested: string | null, cwd: string): Promise<ResumableSession> {
  // Against the SESSION's own directory when we remember one, and only then against the request's.
  //
  // A reconnect often carries no `?cwd=` at all, and `wsConnectionContext` resolves that to the
  // DEFAULT workspace — so a cwd-bound probe asked with the request's directory declines to resume a
  // session that lives somewhere else, and `resolveReattachableId` then mints a NEW id, silently
  // losing the conversation (Codex round 5, P1). The remembered cwd is the same fact the handler
  // already uses for `groupsCwd`, read here because the resume decision needs it first.
  const known = requested === null ? null : rememberedSessionDir(requested);
  const against = known ?? cwd;
  // Awaited BEFORE the resolution rather than inside it, so the pure decision stays a pure
  // decision — the same shape resolveMuseSession takes for its own sqlite probe.
  const isResumableHere = requested !== null && (await copilotSessionExistsForCwd(requested, against));
  return resolveResumableSession(requested, ({ hasLivePty }) => (!hasLivePty && isResumableHere ? requested : null));
}

type SessionDirAdmission = { requested: string | null; sessionId: string; resolvedLive: PtyEntry | undefined; cwd: string; devTerminal: boolean };
type SessionDirAdmitted = { live: PtyEntry | undefined; sessionDir: string };

/**
 * `admitAgentSession` run in the SESSION's directory rather than the request's. A reconnect often
 * carries no `?cwd=`, which `wsConnectionContext` resolves to the DEFAULT workspace — so the
 * request's value is the wrong answer for a session that lives elsewhere, and it was the wrong
 * answer in FOUR places rather than one: the worktree reservation, the admission (which records the
 * cell's directory), the tool groups, and the spawn itself. Fixing only the resume probe meant a
 * cold reconnect resumed the right conversation and then ran it in the workspace (Codex round 6 of
 * #2063, P1). So the caller uses the returned `sessionDir` for everything after this.
 *
 * Call it inside `sessionConnects`: the live entry is read here, after the per-session lock.
 * Returns null when the socket was refused and closed.
 */
async function admitInSessionDir(ws: WebSocket, kind: TerminalWsKind, session: SessionDirAdmission, early: EarlyFrames): Promise<SessionDirAdmitted | null> {
  const { requested, sessionId, resolvedLive, cwd, devTerminal } = session;
  const live = ptys.get(sessionId) ?? resolvedLive;
  const sessionDir = live?.cwd ?? rememberedSessionDir(sessionId) ?? cwd;
  await reserveWorktreeEnvForSpawn(sessionDir, { id: sessionId, live });
  return (await admitAgentSession(ws, kind, { requested, sessionId, live, cwd: sessionDir, devTerminal, early })) ? { live, sessionDir } : null;
}

// copilot connects like CODEX, not like agy/grok/muse: it takes its GUI tools from a per-spawn flag
// (`--additional-mcp-config`), so there is no file in the directory to keep in step — see
// DirectoryMcpWsAgent for the line between the two groups. What it does NOT share with codex is the
// rollout hydration and the separate resume id; both are absent here on purpose.
export async function handleCopilotConnection(deps: WsRouteDeps, ws: WebSocket, req: WsUpgradeRequest) {
  const { url, requested, cwd, unusable, size, early } = acceptTerminalConnection(ws, req);
  const reclaim = reclaimBeforeResolving(ws, "copilot", requested, early);
  if (reclaim && !(await reclaim)) return;
  if (refuseUnusableWorkspace(ws, "copilot", unusable, requested)) return early.discard();
  const attachGuiMcp = url.searchParams.get("gui") !== "0";
  // The remembered-cwd map the resolver reads is hydrated from disk; a reconnect arriving mid-read
  // would see nothing remembered and fall back to the request's directory, which is the case the
  // resolver exists to avoid.
  await devTerminalCwdsHydrated;
  // The GUI tool restriction (#3033), read by the spawn — see the codex handler.
  await guiGroupRestrictionsHydrated;
  const { sessionId, live: resolvedLive } = await resolveCopilotSession(requested, cwd);
  await sessionConnects(sessionId, async () => {
    const admitted = await admitInSessionDir(ws, "copilot", { requested, sessionId, resolvedLive, cwd, devTerminal: !attachGuiMcp }, early);
    if (!admitted) return;
    const { live, sessionDir } = admitted;
    // A project cell's GUI tools are whatever its DIRECTORY registered, read here for the reason
    // codex's handler states: the spawner is sync and this reads Claude Code's config files.
    const mcpGroups = !attachGuiMcp && !live ? await registeredGuiMcpGroups(sessionDir, TOOL_GROUPS).catch(() => []) : [];
    if (!clientStillConnected(ws, "copilot", sessionId, early)) return;
    const startFailureMessage = startFailureMessageFor("copilot");
    const settled = settledEntry(ws, "copilot", sessionId, !!live, early);
    if (!settled) return;
    startAndWire(deps, ws, { id: sessionId, tag: "copilot", early, startFailureMessage, size }, () => {
      const entry = settled.entry
        ? deps.reattachPty(settled.entry, ws, sessionId)
        : deps.spawnCopilotPty(sessionId, ws, null, sessionDir, attachGuiMcp, { mcpGroups });
      entry.active = attachGuiMcp;
      return entry;
    });
  });
}

// Cursor is copilot's twin on identity — `--resume <uuid>` mints and resumes under an id of ours
// (server/agents/cursor/cursor-args.ts) — so the resolver above applies verbatim, remembered cwd and all.
// It differs only in having no GUI MCP to attach: cursor reads MCP from a file and this build
// writes none (spawn-cursor.ts), so there are no groups to resolve and no `?gui=` to honour.
export async function resolveCursorSession(requested: string | null, cwd: string): Promise<ResumableSession> {
  const known = requested === null ? null : rememberedSessionDir(requested);
  // Awaited BEFORE the resolution rather than inside it, so the pure decision stays a pure
  // decision — the same shape resolveCopilotSession and resolveMuseSession take.
  const isResumableHere = requested !== null && (await cursorSessionExistsForCwd(requested, known ?? cwd));
  return resolveResumableSession(requested, ({ hasLivePty }) => (!hasLivePty && isResumableHere ? requested : null));
}

export async function handleCursorConnection(deps: WsRouteDeps, ws: WebSocket, req: WsUpgradeRequest) {
  const { url, requested, cwd, unusable, size, early } = acceptTerminalConnection(ws, req);
  const reclaim = reclaimBeforeResolving(ws, "cursor", requested, early);
  if (reclaim && !(await reclaim)) return;
  if (refuseUnusableWorkspace(ws, "cursor", unusable, requested)) return early.discard();
  // `?gui=` carries TWO things for the other agents — whether to attach the GUI MCP, and whether
  // this socket is the actively-viewed pane — and cursor reads it only for the second, because it
  // has no per-spawn MCP to attach either way. Hard-coding the view half was a real defect and not
  // a cosmetic one: `activityHookEffects("Stop", active)` returns the `waiting` flag ONLY when the
  // pane is inactive, so a grid cell marked active forever finishes its turn in silence — no
  // attention dot, no sound. That is the feature this agent was added for (Codex round 1, P1).
  const singleView = url.searchParams.get("gui") !== "0";
  await devTerminalCwdsHydrated;
  const { sessionId, live: resolvedLive } = await resolveCursorSession(requested, cwd);
  await sessionConnects(sessionId, async () => {
    const admitted = await admitInSessionDir(ws, "cursor", { requested, sessionId, resolvedLive, cwd, devTerminal: !singleView }, early);
    if (!admitted) return;
    const { live, sessionDir } = admitted;
    // The directory's registered groups, written into `.cursor/mcp.json` and approved before the
    // agent reads either. Not for a live REATTACH, and not merely because it would be wasted: the
    // file is shared by every cursor session in the directory, so rewriting it speaks for terminals
    // this connection knows nothing about (spawn-directory-mcp.ts). A lookup that failed arrives as
    // null, and the file is then left alone.
    //
    // Against the SESSION's directory rather than the request's: a reconnect after a server restart
    // often carries no `?cwd=` at all, which would resolve to the default workspace (#1514).
    const mcpGroups = live ? [] : await groupsForDirectoryConfig(sessionDir);
    if (!live) await syncDirectoryMcpForSpawnAsync(sessionId, sessionDir, mcpGroups, syncCursorDirectoryMcp);
    if (!clientStillConnected(ws, "cursor", sessionId, early)) return;
    const settled = settledEntry(ws, "cursor", sessionId, !!live, early);
    if (!settled) return;
    startAndWire(deps, ws, { id: sessionId, tag: "cursor", early, startFailureMessage: startFailureMessageFor("cursor"), size }, () => {
      const entry = settled.entry ? deps.reattachPty(settled.entry, ws, sessionId) : deps.spawnCursorPty(sessionId, ws, null, sessionDir, { mcpGroups });
      // Single view = the attached session IS the actively-viewed pane. A grid cell (`gui=0`) is
      // only "viewed" once focused, and says so with a `view` frame.
      entry.active = singleView;
      return entry;
    });
  });
}

// The map is re-read first: another server on this home may have corrected a session's conversation
// (a hook replacing a timing guess) since this one last read it, and the stale answer would reopen it.
async function resolveAntigravitySession(requested: string | null): Promise<ResumableSession> {
  await refreshAntigravityConversations();
  return resolveResumableSession(requested, (facts) =>
    // The same rule codex resumes by, including the part that is easy to drop: the key is only
    // treated as a conversation id when a conversation by that name EXISTS. Without the check every
    // key resumes, which means a stale one is handed to `agy --conversation` — agy answers a
    // conversation it cannot find by starting a fresh one, silently, under the old session's id.
    agentResumeId(requested, {
      ...facts,
      mappedId: requested ? antigravityConversations.get(requested)?.conversationId : null,
      conversationExists: () => !!requested && antigravityConversationExists(antigravityBrainRoot(), requested),
    }),
  );
}

// Which conversation a grok connection resumes, and under which id it runs.
//
// Shorter than codex's and antigravity's, and the difference is structural rather than an omission:
// grok takes `--session-id <UUID>` for a NEW conversation, so the id the browser holds IS grok's
// own id. There is no mapping to consult and nothing to hydrate — only the on-disk probe.
//
// It resumes even when tmux is alive, which is where this parts company with `agentResumeId`, and
// for the reason resolveSession spells out for claude: if the tmux session dies between the check
// and the spawn, `tmux new-session -A` re-runs the command — and there `--resume <id>` reattaches
// the conversation where `--session-id <id>` ABORTS ("Session ID … is already in use", measured).
// Withholding the resume in that window makes the window fatal.
function resolveGrokSession(requested: string | null, cwd: string): ResumableSession {
  return resolveResumableSession(requested, ({ hasLivePty }) =>
    // Only when a conversation by that name EXISTS in this directory. Without the check every key
    // resumes, which means a stale one is handed to `grok --resume` — and an agent asked for a
    // conversation it cannot find starts a fresh one, silently, under the old session's id.
    !hasLivePty && requested && grokConversationExists(grokSessionsRoot(), cwd, requested) ? requested : null,
  );
}

// Which muse session a connection resumes, and under which id it runs.
//
// A requested key means one of two things, and both are real: a cell reconnecting under a key THIS
// server minted (the mapping says which muse session it started), or a row picked from the history
// list, which IS one of muse's own ids — `session-index.db` holds them per workspace, which is why
// the probe takes the cwd. The map is asked first, for the reason agent-resume.ts gives: a key that
// happens to also name a session must not out-rank the session we recorded for it.
//
// It resumes even when tmux is alive, where codex and agy's RESOLVERS do not (agy's spawner puts the
// mapped conversation in its argv for the same reason), and grok's header has the
// argument: if the tmux session dies between the check and the spawn, `tmux new-session -A` re-runs
// the command — and a spawn with no resume id starts a BRAND NEW muse session under the old key,
// silently losing the conversation. `muse resume` on a session that is already attached costs
// nothing, because tmux discards the argv it reattaches with.
//
// Async like agy's (which re-reads its map first): the probe is a sqlite query, and it is awaited BEFORE the
// resolution rather than inside it so the pure decision stays a pure decision.
async function resolveMuseSession(requested: string | null, cwd: string): Promise<ResumableSession> {
  const mappedId = requested ? (museConversations.get(requested)?.conversationId ?? null) : null;
  // Only asked when the map had no answer — one query, and only on a connection that names a key.
  const isOwnSessionId = !mappedId && requested !== null && (await museSessionExistsForCwd(requested, cwd));
  const resumeId = mappedId ?? (isOwnSessionId ? requested : null);
  return resolveResumableSession(requested, ({ hasLivePty }) => (hasLivePty ? null : resumeId));
}

// The two agents that read their MCP servers from a file in the DIRECTORY rather than from a
// per-session flag: agy from `.agents/mcp_config.json`, grok from `.grok/config.toml`. That one
// fact decides their whole connection shape and is what claude and codex do NOT share — for them
// `?gui=0` picks which tools the session gets, while here every session in a directory reaches
// whatever that directory registered and the flag only keeps a grid cell out of the sidebar.
//
// So this describes what differs between the two, and handleDirectoryMcpAgentConnection below
// owns everything that does not. grok arrived as a copy of antigravity's handler (#1441) and the
// two had already drifted in wording by the time jscpd named them.
export interface DirectoryMcpWsAgent {
  kind: TerminalWsKind;
  /** How a failed start names this agent to the user. */
  label: string;
  /** Awaited BEFORE the session is resolved, for an agent that keeps a session -> conversation map
   *  on disk: a reconnect arriving mid-read would see an empty map and decline to resume a
   *  conversation that is right there, which is the server-restart case the map exists for.
   *
   *  Required rather than optional, and `null` where there is nothing to wait for (grok mints no
   *  id of its own, so it keeps no map) — an agent added later has to answer this question rather
   *  than inherit "no" by leaving a key out. */
  hydrated: Promise<unknown> | null;
  /** Whether the directory's registered tool groups are worth looking up for this agent.
   *
   *  True for all three now, but it is not a constant: it was false for muse while muse reached no
   *  MCP at all, and the lookup reads Claude Code's config files on every spawn — a cost nothing
   *  could act on. What muse does with the answer is still different from the other two (it is
   *  RECORDED against the session rather than written into a file in the directory, because its
   *  plugin registration is per machine — server/agents/muse/muse-mcp.ts), and that difference lives
   *  in its spawner rather than here. */
  readsDirectoryMcpConfig: boolean;
  resolveSession: (requested: string | null, cwd: string) => ResumableSession | Promise<ResumableSession>;
  spawn: (deps: WsRouteDeps) => SpawnDirectoryMcpPty;
}

export const ANTIGRAVITY_WS_AGENT: DirectoryMcpWsAgent = {
  kind: "antigravity",
  label: "Antigravity",
  hydrated: antigravityConversationsHydrated,
  readsDirectoryMcpConfig: true,
  resolveSession: (requested) => resolveAntigravitySession(requested),
  spawn: (deps) => deps.spawnAntigravityPty,
};

export const GROK_WS_AGENT: DirectoryMcpWsAgent = {
  kind: "grok",
  label: "Grok",
  hydrated: null,
  readsDirectoryMcpConfig: true,
  resolveSession: resolveGrokSession,
  spawn: (deps) => deps.spawnGrokPty,
};

export const MUSE_WS_AGENT: DirectoryMcpWsAgent = {
  kind: "muse",
  label: "Muse",
  hydrated: museConversationsHydrated,
  readsDirectoryMcpConfig: true,
  resolveSession: (requested, cwd) => resolveMuseSession(requested, cwd),
  spawn: (deps) => deps.spawnMusePty,
};

// antigravity (?cwd=<dir>, ?session=<id> to reattach/resume), grok and muse, which connect
// identically — see DirectoryMcpWsAgent for why these and not claude or codex. All three take their
// GUI tools from what the DIRECTORY registered rather than from a per-spawn flag; where they differ
// is only in what the spawner then does with that list.
export async function handleDirectoryMcpAgentConnection(agent: DirectoryMcpWsAgent, deps: WsRouteDeps, ws: WebSocket, req: WsUpgradeRequest) {
  const { url, requested, cwd, unusable, size, early } = acceptTerminalConnection(ws, req);
  const reclaim = reclaimBeforeResolving(ws, agent.kind, requested, early);
  if (reclaim && !(await reclaim)) return;
  if (refuseUnusableWorkspace(ws, agent.kind, unusable, requested)) return early.discard();
  const attachGuiMcp = url.searchParams.get("gui") !== "0";
  if (agent.hydrated) await agent.hydrated;
  await devTerminalCwdsHydrated;
  // Resolved against the session's remembered directory when there is one, as copilot's is (#4076).
  const known = requested === null ? null : rememberedSessionDir(requested);
  const { sessionId, live: resolvedLive, resumeConversationId } = await agent.resolveSession(requested, known ?? cwd);
  await sessionConnects(sessionId, async () => {
    // In the session's own directory, not the request's: see admitInSessionDir (#4076).
    const admitted = await admitInSessionDir(ws, agent.kind, { requested, sessionId, resolvedLive, cwd, devTerminal: !attachGuiMcp }, early);
    if (!admitted) return;
    const { live, sessionDir } = admitted;

    // The directory's registered groups, read here because the lookup reads Claude Code's config
    // files and the spawner is sync. Not for a live REATTACH: that session keeps the tools its
    // running process was started with, and rewriting the shared file would speak for every other
    // session in the directory.
    //
    // Read against the SESSION's own directory rather than the request's, and that distinction is not
    // cosmetic (Codex on #1514). `live` is absent for a tmux-only reattach as well as for a spawn — a
    // reconnect after a server restart — and such a reconnect often carries no `?cwd=` at all, which
    // resolves to the DEFAULT workspace. For agy and grok that only meant a file write suppressed
    // downstream, but muse records these groups as the session's entitlement, so another directory's
    // switches would have become this session's. The remembered directory is where the session really runs.
    const mcpGroups = live || !agent.readsDirectoryMcpConfig ? [] : await groupsForDirectoryConfig(sessionDir);
    if (!clientStillConnected(ws, agent.kind, sessionId, early)) return;
    const startFailureMessage = startFailureMessageFor(agent.label);
    const settled = settledEntry(ws, agent.kind, sessionId, !!live, early);
    if (!settled) return;
    // The reattach goes THROUGH startAndWire like the spawn, not around it: reattachPty only swaps
    // the socket and replays the buffer, so returning early here left a reloaded terminal printing
    // output while ignoring every keystroke, and never detaching or reaping on close.
    startAndWire(deps, ws, { id: sessionId, tag: agent.kind, early, startFailureMessage, size }, () => {
      const entry = settled.entry
        ? deps.reattachPty(settled.entry, ws, sessionId)
        : agent.spawn(deps)(sessionId, ws, resumeConversationId, sessionDir, { mcpGroups });
      // Single view (gui) = the attached session IS the actively-viewed pane. A grid dev-terminal
      // cell (gui=0) is only "viewed" once focused, and says so with a `view` frame.
      entry.active = attachGuiMcp;
      return entry;
    });
  });
}

export function mountTerminalWebSockets(deps: WsRouteDeps) {
  // Terminal WebSocket. Uses noServer + manual upgrade routing so it shares the
  // HTTP server with socket.io (the pub/sub at /ws/pubsub) without the two
  // libraries fighting over the "upgrade" event.
  const wss = new WebSocketServer({ noServer: true });
  // Command terminals (the grid's Run menu) get their own WS so the plain-command
  // PTY relay stays clear of the session/hook/transcript machinery on /ws.
  const runWss = new WebSocketServer({ noServer: true });
  // Launcher terminals (a plain shell / codex / any configured command) get their own WS
  // too. Unlike /ws/run these are PERSISTENT & reattachable (they share the /ws session
  // lifecycle — ptys map, reattach, reap grace) but report no activity and keep no transcript.
  const runLaunchWss = new WebSocketServer({ noServer: true });
  // First-class codex sessions — persistent + reattachable like /ws/launch, but running codex
  // with session discovery + resume. Its own endpoint so /ws stays claude-only.
  const runCodexWss = new WebSocketServer({ noServer: true });
  // First-class Antigravity sessions — persistent + reattachable like /ws/launch, but running agy.
  const runAntigravityWss = new WebSocketServer({ noServer: true });
  // First-class grok sessions — same again, running grok under an id this server minted.
  const runGrokWss = new WebSocketServer({ noServer: true });
  const runMuseWss = new WebSocketServer({ noServer: true });
  // First-class copilot sessions — same again, under an id this server minted (`--session-id`).
  const runCopilotWss = new WebSocketServer({ noServer: true });
  // First-class cursor sessions — same again, under an id this server minted (`--resume <uuid>`).
  const runCursorWss = new WebSocketServer({ noServer: true });
  const serverFor: Record<TerminalWsKind, WebSocketServer> = {
    claude: wss,
    run: runWss,
    launch: runLaunchWss,
    codex: runCodexWss,
    antigravity: runAntigravityWss,
    grok: runGrokWss,
    muse: runMuseWss,
    copilot: runCopilotWss,
    cursor: runCursorWss,
  };
  const onUpgrade = (req: IncomingMessage, socket: Duplex, head: Buffer) => {
    const { pathname } = new URL(req.url ?? "/", "http://localhost");
    const kind = terminalWsKind(pathname);
    // Not ours (e.g. /ws/pubsub) — leave it for socket.io's own upgrade handler. This
    // returns BEFORE the origin check on purpose: rejecting here would destroy a socket
    // socket.io is entitled to.
    if (!kind) return;
    const target = serverFor[kind];
    if (!deps.isAllowedOrigin(req.headers.origin, req.socket?.remoteAddress)) {
      console.warn(`[ws] rejected cross-origin upgrade from ${req.headers.origin}`);
      socket.destroy();
      return;
    }
    target.handleUpgrade(req, socket, head, (ws) => {
      attachSocketErrorLogger(ws, kind);
      target.emit("connection", ws, req);
    });
  };
  deps.servers.forEach((server) => server.on("upgrade", onUpgrade));

  wss.on("connection", (ws, req) => void connectSession(ws, req, () => handleClaudeConnection(deps, ws, req)));
  runWss.on("connection", (ws, req) => handleRunConnection(deps, ws, req));
  runLaunchWss.on("connection", (ws, req) => void connectSession(ws, req, () => handleLaunchConnection(deps, ws, req)));
  runCodexWss.on("connection", (ws, req) => void connectSession(ws, req, () => handleCodexConnection(deps, ws, req)));
  runAntigravityWss.on("connection", (ws, req) => void connectSession(ws, req, () => handleDirectoryMcpAgentConnection(ANTIGRAVITY_WS_AGENT, deps, ws, req)));
  runGrokWss.on("connection", (ws, req) => void connectSession(ws, req, () => handleDirectoryMcpAgentConnection(GROK_WS_AGENT, deps, ws, req)));
  runMuseWss.on("connection", (ws, req) => void connectSession(ws, req, () => handleDirectoryMcpAgentConnection(MUSE_WS_AGENT, deps, ws, req)));
  runCopilotWss.on("connection", (ws, req) => void connectSession(ws, req, () => handleCopilotConnection(deps, ws, req)));
  runCursorWss.on("connection", (ws, req) => void connectSession(ws, req, () => handleCursorConnection(deps, ws, req)));
}
