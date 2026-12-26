// Everything this server answers over HTTP, in the order the middleware stack needs.
//
// Moved out of index.ts (#548): a table of ~40 mount calls is a list of what exists, not a
// decision, and reading index.ts should not mean scrolling past it to reach the parts that
// do decide something. The ORDER still matters and is preserved exactly — the plugin tool
// routes must precede mountAllRoutes' /api/plugin/:toolName catch-all, and the SPA fallback
// must come after the static mount.
//
// What arrives as deps is what index.ts owns: the spawners, the session lifecycle, the title
// manager, the tool stores, and `publish` (pub/sub exists only once the HTTP server does).
import path from "node:path";
import express, { type Express } from "express";
import { mountAllRoutes } from "../infra/tools/plugins-registry.js";
import { APP_CONFIG_FILE, mountConfigRoutes } from "../config/config-routes.js";
import { getUpdateStatus } from "../config/update-status.js";
import { loadRemoteHosts, mountRemoteHostsRoutes } from "../backends/hostGateway/remoteHostsRoutes.js";
import { mountRemoteForwardRoutes, mountRemoteRawForwardRoutes } from "../backends/hostGateway/remoteForwardRoutes.js";
import { mountRemoteBytesRoutes } from "../backends/hostGateway/remoteBytesRoutes.js";
import { mountFilesBrowseRoutes } from "../files/files-browse.js";
import { endTmuxSession, mountTmuxRoutes, type TmuxRouteDeps } from "../infra/process/tmux-routes.js";
import { announceCellClose } from "../session/cell-close-announce.js";
import { forgetQuestionOf } from "../session/asked/asked-on-host.js";
import { rememberSessionClosed } from "../session/closed-sessions.js";
import { mountSwitchTokenRoutes } from "../infra/http/switch-token-routes.js";
import { clearSwitchedToken, pinSwitchedToken } from "../session/credentials/token-switch-pins.js";
import { sessionToken } from "../session/credentials/token-sessions.js";
import { noteMovedFrom, takeMovedFrom } from "../session/credentials/rotation-notice.js";
import { rotationLoginLabel } from "../../common/tokenRotation.js";
import { survivingSessions } from "../session/reaping/surviving-sessions.js";
import { mountGridLayoutRoutes } from "./grid-layout-routes.js";
import { mountOfficeDocumentRoutes, mountOfficeSaveWatch, presentCard } from "./office-document-routes.js";
import { officeDocuments, setOfficePresenter } from "../office/index.js";
import { resetOfficeIntro } from "../office/officeSessions.js";
import type { ToolResult } from "../session/types.js";
import { GRID_LAYOUT_FILE } from "../config/grid-layout.js";
import { armedReapIntervalHours } from "../session/reaping/reap-schedule.js";
import { getCwdPresets, getRepoDirs, getSessionIdleReapDays, getQuestionPaneEnabled, getTokenRotation, getUsageGauge } from "../config/config-routes.js";
import { loadDirConfig } from "../config/dir/dir-config.js";
import { repoDirsFromPresets } from "../git/repo-dirs.js";
import { sweepIdleSessionsAsync } from "../session/reaping/reap-idle-sessions.js";
import { mountHookRoute } from "../routes/hook-routes.js";
import { mountPluginRoutes } from "../routes/plugin-routes.js";
import { mountPaneToolRoutes } from "./pane-tool-routes.js";
import { mountBlueprints } from "../blueprint/wiring.js";
import { mountMcpRoutes } from "../routes/mcp-routes.js";
import { guiCallRecorderFor, historyIsGuiOnly } from "../mcp/gui-call-history.js";
import type { SessionAgent } from "../../common/sessionAgent.js";
import { mountSessionRoutes } from "../routes/session-routes.js";
import { mountToolRoutes } from "../routes/tool-routes.js";
import { mountRepoInsights, mountRepoRoutes } from "../routes/repo-routes.js";
import { mountAgentAvailabilityRoutes } from "../routes/agent-availability-routes.js";
import type { AgentAvailability } from "../../common/agentAvailability.js";
import { mountIssueWorkRoutes } from "../routes/issue-work-routes.js";
import { IDLE_PROMPT_EVENT } from "../session/activity/activity-hook.js";
import { mountTerminalReplyRoutes } from "./terminal-reply-routes.js";
import { randomUUID } from "node:crypto";
import { mountSessionAskRoutes } from "./session-ask-routes.js";
import { mountReviewSettingsRoute, reviewSettingsAnswer } from "./review-settings-route.js";
import { mountIssueSessions, type SavedIssueWork } from "./issue-sessions-on-host.js";
import { mountIssueQueuePage, type IssueQueuePage } from "./issue-queue-routes.js";
import { agentAtWorkOnHost, isAtWorkOnHost, isGoneOnHost, runsUnopenedOnHost } from "../session/agents-at-work.js";
import { requireNoAgentIn } from "../session/credentials/worktree-session-limit.js";
import { reviewLoopsOnHost } from "./review-loops-on-host.js";
import { messageOf } from "../errors.js";
import { mountReviewLoopRoutes, type ReviewWorkspaces } from "./review-loop-routes.js";
import { fetchPrReviewState } from "../git/pr-review-state.js";
import { defaultCloneOf } from "../../common/repoDirs.js";
import { spawnedSessions } from "../session/spawned-sessions.js";
import { liveTurnReader } from "../session/live-last-turn.js";
import { mountRequestGates } from "./request-gates.js";
import { captureTerminalScreen } from "../backends/remoteHost/hostScreens.js";
import { onSessionOpenedAnew } from "../session/pty/pty-register.js";
import { captureTerminalHistory } from "../session/pty/terminal-history-on-host.js";
import { sessionExistsHere } from "../backends/remoteHost/hostBindings.js";
import { agentScreenText } from "../session/permissionPane.js";
import { holdOnHost } from "../session/overview/waitsOnDialog.js";
import type { OpenDialog } from "../session/activity/open-dialogs.js";
import { agentHeard, atStartupScreen } from "../session/agent-startup.js";
import { interruptChatSession, sendChatToSession, sendToSession } from "../session/session-input.js";
import { mountChatSendRoute } from "./chat-send-route.js";
import type { SendOptions } from "../backends/remoteHost/terminalInput.js";
import type { ReviewSettings } from "../../common/reviewSettings.js";
import type { SpawnIssueSession } from "../session/spawn/issue-session-spawn.js";
import { mountDirRoutes } from "../routes/dir-routes.js";
import { mountPlayfulMediaRoutes } from "../routes/playful-media-routes.js";
import { mountDirConfigWriteRoute } from "../routes/dir-config-write-route.js";
import { mountDirConfigEntriesRoute } from "../routes/dir-config-entries-route.js";
import { mountGuiMcpRoutes } from "../routes/gui-mcp-routes.js";
import { mountDropRoutes } from "../routes/drop-routes.js";
import { mountAttachmentRoutes } from "../routes/attachment-routes.js";
import { mountOpenDirRoute } from "../files/open-dir.js";
import { mountDirSuggestRoute } from "../files/dir-suggest-route.js";
import { mountCreateDirRoute } from "../files/create-dir-route.js";
import { mountRevealRoute } from "../files/reveal.js";
import { mountOpenFileRoute } from "../files/open-file.js";
import { mountGitRemoteRoute } from "../git/gitRemote.js";
import { mountForgeCountsRoute } from "../git/forge-counts.js";
import { mountNpmPackageRoute } from "../npm/npm-package.js";
import { mountWorktreeRoutes } from "../git/worktree-routes.js";
import { mountPickFileRoute } from "../files/pick-file.js";
import { mountCommandSummaryRoute } from "../session/transcript/command-summary.js";
import { mountCostRoute } from "../session/cost.js";
import { mountShutdownRoute } from "./shutdown-routes.js";
import { mountCollectionRoutes } from "../backends/collections/collections.js";
import { mountCollectionActionIndex } from "../backends/collections/collectionActionIndexRoute.js";
// "Would this collection survive a clone?" — mounts itself beside the collection routes.
import { mountSelfContainmentRoutes } from "../backends/collections/collectionSelfContainment.js";
// "What would publishing this app put on screen?" — computed, never written.
import { mountSharedAppPreviewRoutes } from "../backends/sharedApp/sharedAppPreviewRoutes.js";
import { syncCollectionWatcherRoots } from "../backends/collections/collectionWatchers.js";
import { mountGoogleRoutes } from "../backends/calendar/google.js";
import { mountDataSourceKeyRoutes } from "../config/data-source-key-routes.js";
import { createDataSourceKeyStore } from "../config/data-source-keys.js";
import { mountWikiRoutes } from "../backends/plugins/wiki.js";
import { mountAccountingRoutes } from "../backends/plugins/accounting.js";
import { mountFeedsRoutes } from "../backends/feeds/feeds.js";
import { mountCalendarPushRoutes } from "../backends/calendar/calendarPush.js";
import { listProjectRoots } from "../infra/fs/project-root.js";
import { mountRemoteHostRoutes } from "../backends/remoteHost/index.js";
import { mountBotJobRoutes } from "../backends/botJobs/index.js";
import { mountNotificationRoutes } from "../backends/notifier.js";
import { mountWhisperRoutes } from "../backends/media/whisper.js";
import { mountEditVideoAutoEditRoutes } from "../backends/media/editVideoAutoEdit.js";
import { mountEditVideoWaveformRoute } from "../backends/media/editVideoWaveform.js";
import { mountEditVideoRenderRoutes } from "../backends/media/editVideoRender.js";
import { mountSchedulerRoutes } from "../backends/scheduler/scheduler.js";
import { mountFilesRoutes } from "../backends/files/files.js";
import { mountArtifactImagesRoute } from "../backends/files/artifactImages.js";
import { mountFilesPageRoute, servedPageUrl, type FilesPageDeps } from "../backends/files/filesPage.js";
import type { FileIdentity } from "../files/fileIdentity.js";
import { mountFileGrantRoutes } from "../backends/files/fileGrants.js";
import {
  lastHookEvent,
  hookedSessions,
  markSessionPlaced,
  markUnplacedSession,
  ptys,
  sessionToolGroups,
  sessionToolGroupsHydrated,
  devTerminalSessions,
  devTerminalSessionsHydrated,
  hasAllGuiTools,
  allToolsSessionsHydrated,
  guiGroupRestriction,
  guiGroupRestrictionsHydrated,
  sessionCwd,
  promptCounts,
} from "../session/registry.js";
import { mountShortcutsRoutes } from "../backends/shortcuts.js";
import { mountDecisionRoutes } from "./decision-routes.js";
import { mountWhatsNewRoutes } from "../whatsNew/routes.js";
import { mountFeatureListRoutes } from "../featureList/routes.js";
import { mountHelpRoutes } from "../help/routes.js";
import { mountRoomRoutes } from "./room-routes.js";
import { mountSkillCatalogRoutes } from "./skill-catalog-routes.js";
import { mountLibraryRoutes } from "./library-routes.js";
import { mountWorkRequestRoute } from "./work-request-routes.js";
import { noteUserSession } from "../session/user-sessions.js";
import { showQuietly } from "../session/unplaced-announce.js";
import { githubRepoName } from "../../common/repoEntry.js";
import { mountTranslationRoutes } from "../backends/media/translation.js";
import { mountHtmlDispatchRoute, mountHtmlFileRoute, mountHtmlPreviewRoute } from "../backends/plugins/html.js";
import { mountShapeScriptDispatchRoute } from "../backends/plugins/shapescript.js";
import { mountPresentPathRoot } from "../backends/files/presentPathRoot.js";
import { mountJingleScriptCaller } from "../backends/files/jinglescriptFiles.js";
import { cwdForSession } from "../session/session-cwd.js";
import { mountMulmoScriptDispatchRoute, mountMulmoScriptMediaRoute } from "../backends/plugins/mulmoscript.js";
import { CLAUDE_CWD, MULMOTERMINAL_HOME, PORT, SESSION_ID_RE } from "../config/env.js";
import { FILE_WRITE_CHANNEL, type FileWriteEvent } from "../../common/fileWriteChannel.js";
import { PROMPT_SUBMITTED_CHANNEL, type PromptSubmittedEvent } from "../../common/promptChannel.js";
import { ASK_QUESTION_CHANNEL, openQuestionOf, shouldPublishQuestion, type AskQuestionDone, type AskQuestionEvent } from "../../common/askQuestion.js";
import type { createToolStores } from "../session/tool-store.js";
import type { createClaudeSpawner } from "../session/spawn/agents/spawn-claude.js";
import type { createCodexSpawner } from "../session/spawn/agents/spawn-codex.js";
import type { createGrokSpawner } from "../session/spawn/agents/spawn-grok.js";
import type { createAntigravitySpawner } from "../session/spawn/agents/spawn-antigravity.js";
import type { createMuseSpawner } from "../session/spawn/agents/spawn-muse.js";
import type { createCopilotSpawner } from "../session/spawn/agents/spawn-copilot.js";
import type { createCursorSpawner } from "../session/spawn/agents/spawn-cursor.js";
import type { createTranslationWorker } from "../session/scheduled/translation-worker.js";
import type { createTitleManager } from "../session/list/session-title.js";
import { tmuxHasSession, tmuxHeldSessionIdsAsync, tmuxKillSession, tmuxPanePidsBySessionAsync } from "../infra/process/tmux.js";
import { mountProcessRoutes } from "./process-routes.js";
import { mountAskAnswerRoutes, mountAskUserTool } from "./ask-user-routes.js";
import { askUserDeps } from "./ask-user-on-host.js";
import { mountOverviewOnHost } from "./overview-on-host.js";
import { listProcessDetails } from "../infra/process/process-list.js";
import type { SessionActivityDeps } from "../session/activity/session-activity-deps.js";
import { mountSpaFallback } from "../infra/http/spa-fallback.js";
import { mountRateLimitRoutes, type RateLimitRouteDeps } from "../agents/rate-limit/rate-limit-routes.js";
import { mountLoadRoute } from "./load-routes.js";
import { startEventLoopLag } from "../infra/process/event-loop-lag.js";
import { workspaceForRoute } from "./routeParams.js";
import { reviewWorkspaces } from "./review-workspaces.js";
import { isWorktreeInUse } from "../git/worktree-cleanup.js";
import { git } from "../git/worktrees.js";
import { reviewWorktreesRootDir } from "../config/worktree/worktree-task.js";
import { existsSync, lstatSync, realpathSync } from "node:fs";
import { mountDevUiRedirect } from "../infra/http/dev-ui-redirect.js";
import { clientPort } from "../../common/client-port.js";
import { cloneToWorkIn } from "../git/clone-to-work-in.js";

export interface AppRouteDeps extends SessionActivityDeps {
  /** Which agents could be started, as checked once at server start (#2229). */
  agentAvailability: readonly AgentAvailability[];
  distDir: string;
  /** The config's usage-gauge settings are added here, read from the file on every refresh (#3153). */
  rateLimits: Omit<RateLimitRouteDeps, "usageGauge">;
  /** A rotated session's turn ended on a usage limit: move it to another credential (#2919). */
  onRateLimited?: (sessionId: string) => void;
  /** A live session's turn ended: move it if its credential is at the switch line (#2919). */
  onTurnEnded?: (sessionId: string) => void;
  /** The dialogs on record moved on from `previous` (see HookDeps). */
  noteDialogsMoved: (sessionId: string, previous: readonly OpenDialog[]) => void;
  isAllowedOrigin: (origin: string | undefined, remoteAddress: string | undefined) => boolean;
  /** How much of a session's output the screen capture reads (the PTY buffer's cap). */
  outputBufferLimit: number;
  /** Whether a request's Host is one this server answers to — loopback or an operator-named host. */
  isAllowedHost: (hostHeader: string | undefined) => boolean;
  publish: (channel: string, data: unknown) => void;
  sessionChannel: (id: string) => string;
  toolStores: ReturnType<typeof createToolStores>;
  /** What a session is running, or null when the host cannot tell. Gates the broker's own
   *  tool-call history — see mcp/gui-call-history.ts. */
  agentOfSession: (id: string) => SessionAgent | null;
  toolSummaries: Parameters<typeof mountToolRoutes>[1]["toolSummaries"];
  spawnClaudePty: ReturnType<typeof createClaudeSpawner>["spawnClaudePty"];
  spawnCodexPty: ReturnType<typeof createCodexSpawner>["spawnCodexPty"];
  spawnAntigravityPty: ReturnType<typeof createAntigravitySpawner>["spawnAntigravityPty"];
  spawnGrokPty: ReturnType<typeof createGrokSpawner>["spawnGrokPty"];
  spawnMusePty: ReturnType<typeof createMuseSpawner>["spawnMusePty"];
  spawnCopilotPty: ReturnType<typeof createCopilotSpawner>["spawnCopilotPty"];
  spawnCursorPty: ReturnType<typeof createCursorSpawner>["spawnCursorPty"];
  spawnIssueSession: SpawnIssueSession;
  translateViaHiddenChat: ReturnType<typeof createTranslationWorker>["translateViaHiddenChat"];
  freshenRosterTitle: ReturnType<typeof createTitleManager>["freshenRosterTitle"];
  reap: (id: string) => boolean;
  registerBackgroundSession: (id: string) => void;
}

// The channel a directory-config change is announced on.
const DIR_CONFIG_CHANNEL = "dir-config";

// A live AskUserQuestion dialog, offered to the pane (#1679). Gated HERE rather than in the pane:
// with the switch off no question is published on this channel. The chat and the Overview read theirs
// over HTTP whatever the switch says. The CLOSE is not gated — see shouldPublishQuestion
// for why a switch flipped mid-dialog would otherwise leave live buttons over a closed dialog.
const publishQuestion = (publish: AppRouteDeps["publish"], event: AskQuestionEvent | AskQuestionDone): void => {
  if (shouldPublishQuestion(event, getQuestionPaneEnabled())) publish(ASK_QUESTION_CHANNEL, event);
};

// The two signals behind both halves of the broker-fed history: whether it is written at all, and
// whether the pane tells the user it holds the GUI tools alone. Read here so the two answers are
// built from one reading of the session — they are not the same question (the claim is stricter,
// see historyIsGuiOnly), but they must never be built from different facts.
const sessionCallReporting = (deps: AppRouteDeps, sessionId: string) => ({
  agent: deps.agentOfSession(sessionId),
  reportsOwnCalls: hookedSessions.has(sessionId),
});

// The question dialog a session is blocked on — both writers into a terminal refuse while one is open.
function openQuestionIn(deps: AppRouteDeps): (sessionId: string) => Promise<AskQuestionEvent | null> {
  return async (sessionId) => openQuestionOf(await deps.toolStores.toolCallsStore.get(sessionId), sessionId);
}

// The two routes through which the host types into a cell on the browser's behalf. Both check for a
// dialog in the sender itself, at the write.
function mountTerminalTyping(app: Express, deps: AppRouteDeps): void {
  // Reading a cell's screen and typing a reply into it, from the board's detail panel (#3185).
  mountTerminalReplyRoutes(app, {
    sessionExists: sessionExistsHere,
    captureScreen: (sessionId) => captureTerminalScreen(sessionId, deps.outputBufferLimit),
    captureHistory: captureTerminalHistory,
    openQuestion: openQuestionIn(deps),
    sendReply: (sessionId, text, options) => sendToSession(sessionId, text, options),
    isAllowedOrigin: deps.isAllowedOrigin,
  });
  // The chat view's send: refused while the session waits on a dialog of either kind (#3610).
  mountChatSendRoute(app, {
    openQuestion: openQuestionIn(deps),
    permissionPending: holdOnHost(agentScreenText).permissionPending,
    atStartupScreen,
    sendChat: (sessionId, text, options) => sendChatToSession(sessionId, text, options),
    interruptChat: interruptChatSession,
    isAllowedOrigin: deps.isAllowedOrigin,
  });
}

// Enough of a uuid to tell one send from the next to the same session.
const ASK_NONCE_CHARS = 8;

// The routes an agent runs a review through: talking to a session it started (#3404), and reading
// how a repository wants reviews done (#3407).
/** The clone work on `repo` starts in, as the issue start picks it. */
const reposHere = (): ReturnType<typeof repoDirsFromPresets> => repoDirsFromPresets(getCwdPresets(), getRepoDirs());
const cloneOfRepo = async (repo: string): Promise<string | null> => defaultCloneOf(await reposHere(), repo);
/** The issue queue works on GitHub alone. */
const githubReposHere = async (): Promise<string[]> => (await reposHere()).flatMap(({ repo }) => githubRepoName(repo) ?? []);

const hasTakenPrompt = (session: string): boolean => (promptCounts.get(session) ?? 0) > 0;

/** What the user writes on the Overview (#4361). */
function mountWorkRequests(app: Express, { isAllowedOrigin, spawnIssueSession }: Pick<AppRouteDeps, "isAllowedOrigin" | "spawnIssueSession">): void {
  mountWorkRequestRoute(app, {
    isAllowedOrigin,
    workspace: CLAUDE_CWD,
    repos: githubReposHere,
    spawnSession: spawnIssueSession,
    noteUserSession,
    showQuietly,
    hasTakenPrompt,
  });
}

function mountDevUiRedirectIfNeeded(app: Express): void {
  if (process.env.CLIENT_PORT !== undefined) mountDevUiRedirect(app, clientPort(process.env));
}

function mountMcpAndDevUi(app: Express, deps: AppRouteDeps): void {
  mountMcpRoutes(app, {
    publish: (c, d) => deps.publish(c, d),
    guiCallHistory: (sessionId) => guiCallRecorderFor(sessionId, sessionCallReporting(deps, sessionId), deps.toolStores),
  });
  mountDevUiRedirectIfNeeded(app);
}

/** A repository's declared review settings, or why there are none. */
const reviewSettingsIn = (repo: string, dir: string | null): ReviewSettings | string =>
  (dir === null ? null : loadDirConfig(dir).review) ?? reviewSettingsAnswer(repo, dir, null).message;

const reviewSettingsOf = async (repo: string): Promise<ReviewSettings | string> => reviewSettingsIn(repo, await cloneOfRepo(repo));

/** The worktrees MulmoTerminal starts reviewers in, on the PR's head. */
function reviewerWorkspaces(deps: AppRouteDeps): ReviewWorkspaces {
  return reviewWorkspaces({
    cloneOf: cloneOfRepo,
    root: reviewWorktreesRootDir,
    worktree: {
      git: (args, cwd) => git(args, cwd),
      exists: existsSync,
      isSymlink: (dir) => lstatSync(dir, { throwIfNoEntry: false })?.isSymbolicLink() === true,
      realpath: (dir) => realpathSync(dir),
    },
    spawn: deps.spawnIssueSession,
    recordSpawn: (child, parent) => spawnedSessions.recordSpawn(child, parent),
    markVisible: (session, agent) => markUnplacedSession(session, agent, true, ptys.get(session)?.cwd),
    requireNoAgentIn,
    isInUse: isWorktreeInUse,
  });
}

export function mountReviewRoutes(app: Express, deps: AppRouteDeps): SavedIssueWork {
  mountReviewSettingsRoute(app, { cloneOf: cloneOfRepo, reviewOf: (dir) => loadDirConfig(dir).review });
  const { noteSent, offerReviewers, ...kept } = reviewLoopsOnHost();
  const rememberSent = (child: string, text: string): void => {
    spawnedSessions.rememberSent(child, text);
    noteSent(child, text);
  };
  const ask = {
    spawned: { ...spawnedSessions, rememberSent },
    send: (sessionId: string, text: string, options: SendOptions) => sendToSession(sessionId, text, options),
    openQuestion: openQuestionIn(deps),
    ...holdOnHost(agentScreenText),
    turnReader: liveTurnReader,
    runsUnopened: runsUnopenedOnHost,
    sleep: (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)),
    now: () => Date.now(),
    nonce: () => randomUUID().slice(0, ASK_NONCE_CHARS),
  };
  const close = (session: string) => endTmuxSession(tmuxRouteDeps(deps), session, "close");
  const workspaces = reviewerWorkspaces(deps);
  const reviews = mountReviewLoopRoutes(app, {
    ...ask,
    ...kept,
    settingsOf: reviewSettingsOf,
    prState: fetchPrReviewState,
    isRunning: isAtWorkOnHost,
    agentOf: agentAtWorkOnHost,
    close: async (session) => closeSessionAndCell(deps, session) && (await isGoneOnHost(session)),
    workspaces,
  });
  mountSessionAskRoutes(app, { ...ask, isSettling: reviews.isSettling });
  const work = mountIssueSessions(app, {
    spawnIssueSession: deps.spawnIssueSession,
    ask,
    review: { loops: kept.loops, close, closeIfOurs: kept.closeIfOurs, closeIfAlone: kept.closeIfAlone, dropWorkspace: (loop) => workspaces.drop(loop) },
    cloneOf: cloneToWorkIn(cloneOfRepo),
    reviewSettingsIn,
    areReviewsSettling: reviews.isSettling,
  });
  onSessionOpenedAnew(reviews.openedAnew);
  const start = (): void => {
    // The reviews first: they go by which implementers have ended, and the queue starts those again under the same session.
    reviews
      .resume()
      .catch((err: unknown) => console.error(`[requestReview] the reviews of before could not go on: ${messageOf(err)}`))
      .finally(() => {
        offerReviewers();
        work.start();
      });
  };
  return { queue: work.queue, start };
}

// Ahead of express.json, each carrying its own raw parser: an uploaded file is bytes under its own
// content type, and a .json would otherwise be parsed as a document rather than saved.
function mountRawBodyRoutes(app: Express): void {
  mountDropRoutes(app);
  // The office chat's file (attachment-routes.ts).
  mountAttachmentRoutes(app, { workspace: CLAUDE_CWD });
  // The gateway's drop (#3506).
  mountRemoteRawForwardRoutes(app, { remoteHosts: () => loadRemoteHosts(APP_CONFIG_FILE).hosts });
}

/** Answers what is to be called once the server listens. */
export function mountAppRoutes(app: Express, deps: AppRouteDeps): () => void {
  // FIRST, before any route, parser or static file (request-gates.ts).
  mountRequestGates(app, deps);
  mountRawBodyRoutes(app);

  app.use(express.json({ limit: "25mb" }));

  // Straight after the body parser and BEFORE every /api/plugin handler: rewrite
  // presentDocument / presentHtml's relative `path` to an absolute one under the calling
  // session's own directory (backends/files/presentPathRoot.ts). Registered here rather than
  // next to one of the dispatch routes because more than one of them can take that path,
  // and all of them must see the same, already-absolute value.
  mountPresentPathRoot(app, { cwdForSession, workspace: CLAUDE_CWD });
  mountOfficeRoutes(app, deps);
  // manageJingleScript resolves against the session in its file ops instead
  // (backends/files/jinglescriptFiles.ts); this tells them which session called.
  mountJingleScriptCaller(app, { cwdForSession });

  // The GUI-plugin tool routes this server answers itself: spawnBackgroundChat,
  // manageAccounting, manageCollection (routes/plugin-routes.ts). ALL of them must precede
  // mountAllRoutes' /api/plugin/:toolName catch-all below, which would otherwise take them.
  mountPluginRoutes(app, {
    spawnClaudePty: deps.spawnClaudePty,
    spawnCodexPty: deps.spawnCodexPty,
    spawnAntigravityPty: deps.spawnAntigravityPty,
    spawnGrokPty: deps.spawnGrokPty,
    spawnMusePty: deps.spawnMusePty,
    spawnCopilotPty: deps.spawnCopilotPty,
    spawnCursorPty: deps.spawnCursorPty,
    registerBackgroundSession: deps.registerBackgroundSession,
  });

  // sendToSession / waitForSessionReply / reviewSettings / requestReview / endReview (#3404, #3407, #3409):
  // host tools, before the catch-all.
  const { queue: issueQueue, start: startSavedWork } = mountReviewRoutes(app, deps);

  mountPaneAndAskTools(app, deps);

  mountBlueprints(app, deps.spawnClaudePty, deps.reap);

  // presentHtml View's source-editor dispatch (loadHtml/saveHtml) on
  // /api/plugin/presentHtml. MUST precede mountAllRoutes' /api/plugin/:toolName
  // catch-all (which handles the tool-call); a request without `kind` falls through.
  mountHtmlDispatchRoute(app);

  // presentShapeScript View's source-editor dispatch (loadShape/saveShape) on
  // /api/plugin/presentShapeScript. Same rule as presentHtml above: MUST precede
  // mountAllRoutes' catch-all, and a request without `kind` falls through to the
  // package's tool-call execute.
  mountShapeScriptDispatchRoute(app);

  // presentMulmoScript: the View's dispatch (kind router) AND the tool-call both
  // handled by the mulmoscript backend (realpath guard + autoGenerateMovie trigger
  // the generic catch-all lacks). MUST precede mountAllRoutes. The media route
  // (movie/PDF bytes for the View's fetchMediaBlob) has its own path.
  mountMulmoScriptDispatchRoute(app);
  // Plugin routes on paths of their own, so the catch-all cannot take them: the media route above, and editVideo's
  // automatic edit (a job the card polls), its transcript corrections, its waveform and its render.
  [mountMulmoScriptMediaRoute, mountEditVideoAutoEditRoutes, mountEditVideoWaveformRoute, mountEditVideoRenderRoutes].forEach((mount) => mount(app));

  // Mount each enabled GUI plugin's REST routes (e.g. POST /api/markdown,
  // POST /api/form). The GUI MCP server dispatches tool calls to these.
  mountAllRoutes(app);

  // Read-side collection routes (GET /api/collections/list + /:slug/detail) over the
  // shared workspace, backing the @mulmoclaude/collection-plugin presentCollection
  // card and (later) the collections toolbar. The engine itself is configured below
  // once CLAUDE_CWD is the confirmed workspace.
  [mountCollectionRoutes, mountCollectionActionIndex, mountSelfContainmentRoutes, mountSharedAppPreviewRoutes].forEach((mount) => mount(app));

  // Read-only wiki routes (GET /api/wiki[?slug=] + /graph + /lint) over the shared
  // workspace, thin consumers of @mulmoclaude/core/wiki/server. Claude authors the wiki
  // via the real CLI in the terminal; MT's overlay only browses. Mounted before the /api
  // SPA fallback.
  mountWikiRoutes(app, { workspace: CLAUDE_CWD });

  // Accounting dispatch route (POST /api/accounting) from @mulmoclaude/accounting-plugin.
  // Drives BOTH the AccountingView (configureAccountingHost.apiCall) and the
  // manageAccounting host tool below. The engine is configured (workspace + pub/sub)
  // further down, once CLAUDE_CWD + pubsub exist.
  mountAccountingRoutes(app);

  // Collection Refresh route (POST /api/collections/:slug/refresh) from
  // @mulmoclaude/core/feeds — fetches declarative feeds or dispatches an agent-ingest
  // worker. Backs the collection-view Refresh button. The engine is configured below.
  mountFeedsRoutes(app);

  // The other direction: POST /api/collections/:slug/calendar-push writes a collection's
  // records to the Google calendar its schema declares (path per MulmoClaude's
  // API_ROUTES.collections.calendarPush). Backs the collection-view Push button; reads the
  // workspace from the collection host configured below.
  mountCalendarPushRoutes(app);

  // The projects a request may name, for a picker: ids and labels only — the paths they stand
  // for stay server-side (server/infra/fs/project-root.ts).
  //
  // Deliberately OUTSIDE `/api/collections/*`. MulmoClaude's `src/config/apiRoutes.ts` is the
  // naming authority in that namespace and has no project concept at all — it is a
  // single-workspace app — so there is nothing to match and nothing to drift from. Mounting it
  // there would also shadow `/api/collections/:slug` for a collection named `projects`.
  app.get("/api/collection-projects", (_req, res) => {
    res.json({ projects: listProjectRoots() });
  });

  // Notification REST surface (list active / history, dismiss one) — backs the toolbar
  // bell. The engine is configured below once pubsub + the workspace exist.
  mountNotificationRoutes(app);

  // Scheduler REST surface (read-only): every registered task with its execution state, and the
  // run log. Backs a future tasks UI, and answers "did the worklog ever actually run?" today.
  // The tasks themselves are loaded + started below, once the spawn infra exists.
  mountSchedulerRoutes(app, { workspace: CLAUDE_CWD });

  // Raw file serving (GET /api/files/raw?path=[&cwd=]) — backs collection image/file
  // fields, custom-view <img> URLs, and terminal file-path links. Rooted at the shared
  // workspace; a `?cwd=` is honoured only for a live session's own directory, and an absolute
  // path with no `?cwd=` is served from whichever of those directories holds it.
  mountFilesRoutes(app, servedDirectories);
  mountFilesPageRoute(app, servedDirectories);
  mountFileGrantRoutes(app);

  // Serve presentHtml pages for the View's iframe (GET /artifacts/html/<rest>) with an HTML preview
  // CSP, and the images a document names under artifacts/images at the URL the shared markdown
  // renderer gives them (GET /artifacts/images/<rest>, MulmoClaude's mount).
  [mountHtmlPreviewRoute, mountArtifactImagesRoute].forEach((mount) => mount(app, { workspace: CLAUDE_CWD }));

  // The same, for a page presentHtml was POINTED at rather than wrote (GET
  // /htmlfile/<scope>/…, built by htmlFileUrl). No containment root — see the route.
  mountHtmlFileRoute(app);

  // Shared launcher favorites (GET/PUT /api/shortcuts) over the same
  // <workspace>/config/shortcuts.json MulmoClaude uses — backs the collections toolbar.
  mountShortcutsRoutes(app, { workspace: CLAUDE_CWD });

  // Read-only decision log (GET /api/decisions?cwd=) — the questions a human was asked in this
  // project and what they chose, read back out of Claude's own transcripts. Writes nothing.
  mountDecisionRoutes(app);

  mountGuidePageRoutes(app);

  // The other MulmoTerminal servers this one forwards to over ssh tunnels (GET /api/remote-hosts).
  mountRemoteHostsRoutes(app, { configFile: APP_CONFIG_FILE, localVersion: () => getUpdateStatus().version });
  // ...as JSON, and their files and rendered documents as bytes, for a remote cell's Files pane Preview.
  [mountRemoteForwardRoutes, mountRemoteBytesRoutes].forEach((mount) => mount(app, { remoteHosts: () => loadRemoteHosts(APP_CONFIG_FILE).hosts }));

  // Where this install keeps its docs and source, for the bundled help skill (GET /api/help/sources).
  mountHelpRoutes(app);

  // Local voice input (POST /api/transcribe + model status/download) — macOS only,
  // whisper.cpp via @mulmoclaude/core/whisper. Models live in the shared
  // <workspace>/models dir, so a download by either app is reused.
  mountWhisperRoutes(app, { workspace: CLAUDE_CWD });

  // Runtime UI-string translation (POST /api/translation), backing the shared
  // @mulmoclaude/core/translation/client. The HTTP contract + on-disk cache schema
  // match MulmoClaude (so the <workspace>/data/translation cache is shared between the
  // apps), but the LLM step is MulmoTerminal's own: deps.translateViaHiddenChat spawns a
  // hidden background claude session (NEVER `claude -p`) and is filtered from the
  // sidebar (see session/scheduled/translation-worker.ts).
  mountTranslationRoutes(app, { workspace: CLAUDE_CWD, translateBatch: deps.translateViaHiddenChat });

  // The agent-facing MCP surface (routes/mcp-routes.ts): the in-process GUI MCP server over
  // Streamable HTTP, and the worker-only landing point the hidden translation worker reports to.
  // The broker is the history source for agents without hooks; Claude's hook history must not be doubled.
  mountMcpAndDevUi(app, deps);
  // Serve Vite build output
  app.use(express.static(deps.distDir));

  // SPA fallback for vue-router history mode: a hard reload / deep-link of a client
  // route (e.g. /terminals, /collections/foo) must serve index.html. Mounted AFTER
  // express.static so real asset files win, and after the /artifacts/html preview
  // route (registered above) so it wins too. SPA_FALLBACK_RE reserves the single /api
  // prefix — see server/spa-fallback.ts for why that's sufficient.
  mountSpaFallback(app, deps.distDir);

  // The agent hook endpoint (routes/hook-routes.ts). Session lifecycle, the title
  // bookkeeping and the tool stores stay here; the fan-out that reads them moves out.
  mountSessionFacingRoutes(app, deps);
  mountSwitchToken(app, deps);
  mountProcessesPageRoutes(app, deps);
  mountOverview(app, { ...deps, issueQueue });
  mountGridLayoutRoutes(app, { file: GRID_LAYOUT_FILE, isAllowedOrigin: deps.isAllowedOrigin, attachedSessionIds });
  return startSavedWork;
}

// The session-facing half: hooks, tool history, and everything the browser asks about a
// directory or a repository. Split from the block above only to keep each readable — the
// order across the two is still the order they are mounted in.

// What the tools pane's routes need, gathered here so the mount list below stays a list.
const toolRouteDeps = (deps: AppRouteDeps): Parameters<typeof mountToolRoutes>[1] => ({
  stores: deps.toolStores,
  onToolResult: noteOfficeToolResult,
  toolSummaries: deps.toolSummaries,
  sessionToolGroups,
  sessionToolGroupsHydrated,
  hasAllGuiTools,
  allToolsSessionsHydrated,
  guiGroupRestriction,
  guiGroupRestrictionsHydrated,
  isGridSession: (id) => devTerminalSessions.has(id),
  devTerminalSessionsHydrated,
  // Built from the same two signals as the broker's recorder, but with the stricter rule the
  // user-facing claim needs — see historyIsGuiOnly for why the pane must not answer this the
  // moment a session id exists.
  guiOnlyHistory: (id) => historyIsGuiOnly(sessionCallReporting(deps, id)),
  publish: (c, d) => deps.publish(c, d),
  sessionChannel: deps.sessionChannel,
  questionPaneEnabled: getQuestionPaneEnabled,
  permissionPending: holdOnHost(agentScreenText).permissionPending,
  idleNudge: (session) => lastHookEvent.get(session) === IDLE_PROMPT_EVENT,
  started: agentHeard,
  atStartupScreen,
});

// MulmoOffice's documents. Mounted BEFORE the plugin routes: the save watch only sees a pane's save
// go by on its way to whichever of them takes it.
// The guide pages the package ships, read in the app: the dated release guides a user has not been
// shown since their last upgrade, recorded as seen as they are answered (POST /api/whats-new), and
// the list of every feature for Settings' Help group (GET /api/feature-list).
function mountGuidePageRoutes(app: Express): void {
  mountWhatsNewRoutes(app);
  mountFeatureListRoutes(app);
}

function mountOfficeRoutes(app: Express, deps: AppRouteDeps): void {
  const panes = {
    storeToolResult: deps.toolStores.storeToolResult,
    publish: (channel: string, data: unknown) => deps.publish(channel, data),
    sessionChannel: deps.sessionChannel,
  };
  setOfficePresenter((sessionId, card) => {
    presentCard(panes, sessionId, card).catch((err: unknown) => console.warn("[office] showing a moved document failed:", err));
  });
  mountOfficeSaveWatch(app, officeDocuments);
  mountOfficeDocumentRoutes(app, { documents: officeDocuments, isAllowedOrigin: deps.isAllowedOrigin, ...panes });
}

/** What MulmoOffice's documents hear from a session's hooks, beside whoever else asked to hear. */
function officeHooks(alsoOnTurnEnded: AppRouteDeps["onTurnEnded"]) {
  return {
    onConversationChanged: (sessionId: string) => {
      resetOfficeIntro(sessionId);
      officeDocuments.noteConversationChanged(sessionId).catch((err: unknown) => console.warn("[office] recording a changed conversation failed:", err));
    },
    onTurnEnded: (sessionId: string, reply?: string) => {
      alsoOnTurnEnded?.(sessionId);
      officeDocuments.noteTurnEnded(sessionId, reply).catch((err: unknown) => console.warn("[office] recording a turn's end failed:", err));
    },
  };
}

/** A result shown in a pane may be a document MulmoOffice keeps (server/office/documents.ts). */
function noteOfficeToolResult(sessionId: string, result: ToolResult, byAgent: boolean): void {
  const toolName = typeof result.toolName === "string" ? result.toolName : "";
  officeDocuments
    .noteToolResult(sessionId, { toolName, title: result.title, data: result.data }, byAgent)
    .catch((err: unknown) => console.warn("[office] recording a shown document failed:", err));
}

// The two ways the browser writes a file: the Files view's editor (GET /api/files/browse/{list,text,md},
// PUT .../write — all ?cwd=&path=, contained within that project dir) and the Settings form's
// directory config (PUT /api/dir-config, #2722). They share one backup store, and a directory's
// config saved by either tells every view the same way.
// What the raw and page routes serve from: the workspace and every live session's directory.
const servedDirectories: FilesPageDeps = { workspace: CLAUDE_CWD, sessionCwds: () => [...ptys.values()].map((entry) => entry.cwd) };

function mountBrowserFileWrites(app: Express, publish: AppRouteDeps["publish"]): void {
  const backupRoot = path.join(MULMOTERMINAL_HOME, "backups");
  const onDirConfigWritten = (cwd: string) => publish(DIR_CONFIG_CHANNEL, { cwd });
  const pageUrl = (cwd: string | null, pathRel: string, refused: FileIdentity) => servedPageUrl(servedDirectories, cwd, pathRel, refused);
  mountFilesBrowseRoutes(app, { defaultCwd: CLAUDE_CWD, backupRoot, onDirConfigWritten, pageUrl });
  mountDirConfigWriteRoute(app, { backupRoot, onDirConfigWritten });
  mountDirConfigEntriesRoute(app, { backupRoot, onDirConfigWritten });
}

// What a cell's path menu asks about its directory.
function mountCellPathRoutes(app: Express, isAllowedOrigin: AppRouteDeps["isAllowedOrigin"]): void {
  // GRID-ONLY (dev_tool): POST /api/git-remote reports a cell dir's GitHub repository
  // URL (null if it isn't a GitHub repo), so the header can offer an "open on GitHub" link.
  mountGitRemoteRoute(app, { isAllowedOrigin });
  // POST /api/forge-counts — the open issue / pull request counts beside a cell's path.
  mountForgeCountsRoute(app, { isAllowedOrigin });
  // POST /api/npm-package — the published npm package a cell's directory belongs to, linked beside its path.
  mountNpmPackageRoute(app, { isAllowedOrigin });
}

// The launch form's Working directory field: is it there, which subdirectories complete it, and making it.
function mountLaunchDirRoutes(app: Express): void {
  mountDirSuggestRoute(app);
  mountCreateDirRoute(app);
}

function mountSessionFacingRoutes(app: Express, deps: AppRouteDeps): void {
  mountHookRoute(app, {
    setWorking: deps.setWorking,
    setWaiting: deps.setWaiting,
    raiseDialog: deps.raiseDialog,
    setBackground: deps.setBackground,
    noteDialogsMoved: deps.noteDialogsMoved,
    publishActivity: deps.publishActivity,
    forgetTitle: deps.forgetTitle,
    noteTitleTurn: deps.noteTitleTurn,
    noteWorkPhase: deps.noteWorkPhase,
    maybeGenerateTitle: deps.maybeGenerateTitle,
    recordToolCallStart: deps.toolStores.recordToolCallStart,
    recordToolCallEnd: deps.toolStores.recordToolCallEnd,
    publishDirConfig: (cwd) => deps.publish(DIR_CONFIG_CHANNEL, { cwd }),
    publishFileWrite: (file) => deps.publish(FILE_WRITE_CHANNEL, { file } satisfies FileWriteEvent),
    publishPromptSubmitted: (sessionId) => deps.publish(PROMPT_SUBMITTED_CHANNEL, { sessionId } satisfies PromptSubmittedEvent),
    publishQuestion: (event) => publishQuestion(deps.publish, event),
    // Express serves the built SPA on PORT; under `yarn dev` the UI is Vite's own server,
    // whose port the backend only knows when CLIENT_PORT is set in its environment.
    uiPort: String(process.env.CLIENT_PORT || PORT),
    ...(deps.onRateLimited ? { onRateLimited: deps.onRateLimited } : {}),
    ...officeHooks(deps.onTurnEnded),
  });

  // The tools pane: the toolResult sink, its replay, the available-tool list and the
  // call history (see routes/tool-routes.ts).
  mountToolRoutes(app, toolRouteDeps(deps));

  // The /prs and /issues views (see routes/repo-routes.ts).
  mountRepoRoutes(app);
  mountRepoInsights(app);
  mountAgentAvailabilityRoutes(app, deps.agentAvailability);

  // Starting work FROM an issue row in that view: the worktree plus its seeded session (#1173).
  mountIssueWorkRoutes(app, { spawnIssueSession: deps.spawnIssueSession, isAllowedOrigin: deps.isAllowedOrigin });

  // What the host types into a cell for the browser: the board's reply (#3185) and the chat's send (#3610).
  mountTerminalTyping(app, deps);

  // GET/POST /api/config (workspace dir + directory presets) — in its own module.
  // GRID-ONLY (dev_tool): backs the grid launcher's default dir + the settings
  // modal's directory presets. The single view never calls it.
  // A directory saved here is a project the collection watchers should mount for, and the sync
  // is otherwise a 60s poll — long enough that a new project's first collection looks broken.
  mountConfigRoutes(app, CLAUDE_CWD, () => {
    void syncCollectionWatcherRoots().catch((err: unknown) => {
      console.warn("[collection-watchers] sync after a config write failed", err);
    });
  });

  mountBrowserFileWrites(app, deps.publish);

  // Directory-scoped reads for a terminal cell: scripts, skills, dir config, git status,
  // PR phase, resolved header, custom sound. All keyed by ?cwd= (see routes/dir-routes.ts).
  mountDirRoutes(app);
  mountLaunchDirRoutes(app);
  mountPlayfulMediaRoutes(app);
  mountSkillCatalogRoutes(app, { evals: { spawnSession: deps.spawnIssueSession } });
  mountLibraryRoutes(app, { promote: { spawnSession: deps.spawnIssueSession, isAllowedOrigin: deps.isAllowedOrigin } });
  mountGuiMcpRoutes(app);

  // GRID-ONLY (dev_tool): POST /api/open-dir reveals a cell's working directory in the
  // OS file manager (a browser tab can't, but this local server can).
  mountOpenDirRoute(app, { isAllowedOrigin: deps.isAllowedOrigin });
  // POST /api/files/reveal shows a file or folder in the OS file manager, so something the agent
  // produced can be dragged into another app (#2039). Same local-only guard as the route above.
  mountRevealRoute(app, { isAllowedOrigin: deps.isAllowedOrigin });
  // POST /api/files/open hands a file to the OS's default application, for the types the browser
  // can only download (#2038). Same local-only guard as the two routes above.
  mountOpenFileRoute(app, { isAllowedOrigin: deps.isAllowedOrigin });

  mountCellPathRoutes(app, deps.isAllowedOrigin);

  // GRID-ONLY (dev_tool): /api/worktrees — detect a git repo, list/create/remove the
  // per-agent worktrees a cell launches into, so several agents work one repo in
  // isolated working trees.
  mountWorktreeRoutes(app, { isAllowedOrigin: deps.isAllowedOrigin });
  mountRoomRoutes(app, { isAllowedOrigin: deps.isAllowedOrigin });

  // POST /api/pick-file opens the OS file dialog and returns the chosen absolute
  // path(s) — how a browser tab inserts a real filesystem path into the terminal
  // (the browser hides paths from drag/drop and <input type=file>).
  mountPickFileRoute(app, { isAllowedOrigin: deps.isAllowedOrigin });

  // POST /api/command/summarize runs `claude -p` headless over a Run cell's captured
  // terminal output and returns a short Errors/Warnings/cause/fix summary (issue #246).
  // Same-origin guarded like the other local-action routes.
  mountCommandSummaryRoute(app, { isAllowedOrigin: deps.isAllowedOrigin });

  // The 5h / 7d rate-limit gauge (#387): where the probe reports and where the header reads.
  mountRateLimitRoutes(app, { ...deps.rateLimits, usageGauge: getUsageGauge });

  // GET /api/load — this machine's load average, drawn beside those gauges (#1786), and how late
  // the server's own loop has run (#3801).
  startEventLoopLag();
  mountLoadRoute(app);

  // GET /api/cost — estimated $ cost (session + today/month roll-up) for a project's
  // sessions, from public per-model pricing. Read-only; shown in the Settings modal (#245).
  mountCostRoute(app, { resolveCwd: workspaceForRoute });
  mountShutdownRoute(app);

  // POST /api/remote-host/connect|disconnect + GET /status — start/stop the
  // Firestore host loop from the toolbar Connect control. Same-origin guarded like
  // the other local-only routes; the connect idToken is never logged.
  mountRemoteHostRoutes(app, { isAllowedOrigin: deps.isAllowedOrigin });

  // GET/POST /api/bot-tokens + DELETE /api/bot-tokens/:id — mint and revoke the secret a remote bot
  // sends to mulmoserver's submitBotJob for this host (backends/botJobs). Needs the connection above.
  mountBotJobRoutes(app);

  // GET /api/google/status + POST /api/google/authorize|unlink — the Settings modal's
  // Google account link. Consent needs a browser on THIS machine (loopback listener),
  // which is exactly the local-browser case; `mulmoterminal google login` is the
  // fallback for remote setups. Same-origin guarded; tokens never reach a response.
  mountGoogleRoutes(app, { isAllowedOrigin: deps.isAllowedOrigin });
  mountDataSourceKeyRoutes(app, { isAllowedOrigin: deps.isAllowedOrigin, store: createDataSourceKeyStore() });

  // Sidebar listing, one session's detail, the grid's attention poll, the tool timeline and
  // codex's own sessions (see routes/session-routes.ts).
  mountSessionRoutes(app, { freshenRosterTitle: deps.freshenRosterTitle, publishActivity: deps.publishActivity, agentOfSession: deps.agentOfSession });

  // Explicit close (reliable deps.reap over HTTP) + one-shot orphan cleanup. Extracted to a
  // module so the origin guard / id validation / orphan-selection boundary are testable.
  // Shared by the orphan cleanup (which must never deps.reap a resumable session) and the phone's
  // session picker (which must never OFFER a non-resumable one) — the same rule read from
  // both directions, so they can't drift apart.

  mountTmuxRoutes(app, tmuxRouteDeps(deps));
}

function attachedSessionIds(): string[] {
  return [...ptys].filter(([, entry]) => entry.ws).map(([id]) => id);
}

/** The tmux routes' production wiring, exported so a spec can hold it to what the routes assume. */
export function tmuxRouteDeps(deps: Pick<AppRouteDeps, "isAllowedOrigin" | "reap">): TmuxRouteDeps {
  return {
    isAllowedOrigin: deps.isAllowedOrigin,
    isValidSessionId: (id) => SESSION_ID_RE.test(id),
    reapSession: deps.reap,
    hasTmux: tmuxHasSession,
    killTmux: tmuxKillSession,
    requestCellClose: markCloseRequested,
    markPlaced: markSessionPlaced,
    rememberClosed: rememberSessionClosed,
    forgetQuestion: forgetQuestionOf,
    announceCellClose,
    heldSessionIds: tmuxHeldSessionIdsAsync,
    sweep: () => sweepIdleSessionsAsync(Date.now(), getSessionIdleReapDays()),
    // `Date.now()` is read HERE rather than inside the builder, which stays pure and takes the
    // moment as a number (session/reaping/surviving-sessions.ts).
    survivingSessions: () => survivingSessions(Date.now(), getSessionIdleReapDays()),
    armedReapIntervalHours,
  };
}

/** Ends the session and closes its cell, as the grid's own close does. */
export const closeSessionAndCell = (deps: Pick<AppRouteDeps, "isAllowedOrigin" | "reap">, sessionId: string): boolean =>
  endTmuxSession(tmuxRouteDeps(deps), sessionId, "close").ended;

// The live entry's exit then tells its cell the session ended (#3067); nothing to mark without one.
function markCloseRequested(id: string): () => void {
  const entry = ptys.get(id);
  if (!entry) return () => undefined;
  entry.closeRequested = true;
  return () => {
    entry.closeRequested = false;
  };
}

// Moving a rotated session to the subscription a user picked on its cell's mark (#2950).
function mountSwitchToken(app: Express, deps: AppRouteDeps): void {
  mountSwitchTokenRoutes(app, {
    isAllowedOrigin: deps.isAllowedOrigin,
    isValidSessionId: (id) => SESSION_ID_RE.test(id),
    rotation: getTokenRotation,
    sessionToken,
    pin: pinSwitchedToken,
    clearPin: clearSwitchedToken,
    noteMovedFrom,
    dropMovedFrom: (sessionId) => {
      takeMovedFrom(sessionId);
    },
    labelOf: (tokenId) => rotationLoginLabel(getTokenRotation(), tokenId),
    reapSession: deps.reap,
    hasTmux: tmuxHasSession,
    killTmux: tmuxKillSession,
  });
}

// The Processes page (#2219): what each session is running, and ending one of those processes.
function mountProcessesPageRoutes(app: Express, deps: AppRouteDeps): void {
  mountProcessRoutes(app, {
    isAllowedOrigin: deps.isAllowedOrigin,
    listProcesses: listProcessDetails,
    listPanePids: tmuxPanePidsBySessionAsync,
    cwdOf: sessionCwd,
    sendSignal: (pid, signal) => process.kill(pid, signal),
  });
}

// showInPane / requestCheck (#3022) and askUser (#4229): host tools, before the /api/plugin/:toolName catch-all.
export function mountPaneAndAskTools(app: Express, deps: Pick<AppRouteDeps, "publish" | "isAllowedOrigin">): void {
  mountPaneToolRoutes(app, { publish: (channel, data) => deps.publish(channel, data) });
  mountAskUserTool(app, askUserDeps(deps));
}

interface OverviewDeps extends Pick<AppRouteDeps, "publish" | "isAllowedOrigin" | "spawnIssueSession"> {
  toolStores: { toolCallsStore: Pick<AppRouteDeps["toolStores"]["toolCallsStore"], "get"> };
  issueQueue: IssueQueuePage;
}
export function mountOverview(app: Express, deps: OverviewDeps): void {
  mountWorkRequests(app, deps);
  mountOverviewOnHost(app, (session) => deps.toolStores.toolCallsStore.get(session), deps.issueQueue.items);
  mountIssueQueuePage(app, { queue: deps.issueQueue, isAllowedOrigin: deps.isAllowedOrigin });
  mountAskAnswerRoutes(app, askUserDeps(deps));
}
