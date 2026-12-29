<script setup lang="ts">
import { cellForPanelResume } from "./launchCell";
import { openCellAt } from "../composables/useNewTerminal";
import { cellSlotKey } from "./cellSlotKey";
import { whileRemovingWorktree } from "./worktreeRemovals";
import { ref, computed, nextTick, watch, onMounted, onUnmounted, useTemplateRef } from "vue";
import { useI18n } from "vue-i18n";
import TerminalView from "./Terminal.vue";
import { libraryViewOpen } from "../composables/useLibraryView";
import { usePubSub } from "../composables/usePubSub";
import { useImeAwareEnter } from "../composables/useImeAwareEnter";
import { useBusyAction } from "../composables/useBusyAction";
import { useCellChrome } from "../composables/useCellChrome";
import { useGitStatus } from "../composables/useGitStatus";
import { useWorkItem } from "../composables/useWorkItem";
import { dismissWorkCommentFailure, visibleWorkCommentFailure } from "../composables/workCommentNotice";
import { formatCwd } from "./cwdDisplay";
import { worktreeLabel } from "../../common/worktreePath";
import { isSameDirPath } from "../../common/dirPathKey";
import { isTurnEndEvent } from "../../common/endedWhileDown";
import DirBadge from "./DirBadge.vue";
import DirIcon from "./DirIcon.vue";
import CollectionMark from "./CollectionMark.vue";
import { isCellContext, isCellUsage, type CellContext, type CellUsage } from "./cellPayload";
import { asTerminalAgent, type TerminalAgent } from "../../common/sessionAgent";
import { hasTranscriptReader } from "../../common/transcriptAgents";
import { opensOnConfiguredDefault } from "./cellLaunchAgent";
import { launchAgentPick } from "../composables/launchAgentPick";
import { customAgentIdOf, customAgentPick, isCustomAgentId, type AgentPick, type CustomAgent } from "../../common/customAgents";
import { accountLabel, type AgentAccount } from "../../common/agentAccounts";
import type { CellCredential } from "../composables/cellCredential";
import AccountMark from "./AccountMark.vue";
import { unsavedWork } from "./unsavedWork";
import { shouldPromptTidy } from "./mergedTidy";
import { usageBadge } from "./cellDisplay";
import { applyActivityPush, cellHeaderText, cellHeaderTooltip, type ActivityPush } from "./cellActivity";
import { MEMO_MAX_LENGTH, normalizeMemo } from "../../common/sessionMemo";
import { asSessionCollection, type SessionCollection } from "../../common/sessionCollection";
import { preferredLaunchDir, shouldSyncLaunchDir } from "./launchDir";
import CellLaunchForm from "./CellLaunchForm.vue";
import GitBranchChip from "./GitBranchChip.vue";
import WorkItemChip from "./WorkItemChip.vue";
import WorktreeEnvChip from "./WorktreeEnvChip.vue";
import PeerNameChip from "./PeerNameChip.vue";
import CellTidyPrompt from "./CellTidyPrompt.vue";
import WorkCommentNotice from "./WorkCommentNotice.vue";
import ModelContextBadge from "./ModelContextBadge.vue";
import type { LaunchChoice } from "./wsUrl";
import type { RunCommand } from "./runCommand";
import { useHeaderButtons } from "../composables/useHeaderButtons";
import { CELL_CHIP_IDS, isCellChipId } from "../../common/headerChips";
import CellPathMenu from "./CellPathMenu.vue";
import { registerCellAction } from "../composables/useCellAction";
import type { CellSelfAction } from "../../common/headerActions";
import { reapSessionOnServer, restartSession, switchTokenOnServer } from "../composables/restartSession";
import { accountSwitchChoices } from "../composables/accountSwitchChoices";
import { useAppConfig } from "../composables/useAppConfig";
import { useRateLimits } from "../composables/useRateLimits";
import TimelineOverlay from "./TimelineOverlay.vue";
import CopyCodeBlock from "./CopyCodeBlock.vue";
import { pickFileInto, revealDir } from "../composables/useHeaderAction";
import CockpitHeader from "./CockpitHeader.vue";
import BurnerMark from "./BurnerMark.vue";
import { burnerLabel, burnerOf, effortOfView } from "./burner";
import QuietMark from "./QuietMark.vue";
import { hasGoneQuiet } from "./quietSession";
import CockpitRowMenu from "./CockpitRowMenu.vue";
import CellChromeButtons from "./CellChromeButtons.vue";
import { isCellSunk, SUNK_CELL } from "./cellParked";
import { cellChromeBinding } from "./cellChromeBinding";
import type { CwdPreset } from "./presets";
import type { Launcher, LaunchPick } from "./launchers";
import { shellLauncher } from "./gridTabs";
import { activityStatus, CELL_BACKGROUND_KEY, CELL_STATUS_KEY, workingInBackground, type AttentionStatus } from "./attentionStatus";
import { useMissedAttention } from "../composables/useMissedAttention";
import { isThumbnail, type AgentReport, type GridCellEmits, type GridCellProps } from "./gridCell";
import { shouldZoomOnHeaderClick } from "./cellHeaderZoom";
import {
  CELL_ACTIONS,
  CELL_BTN,
  CELL_BTN_BOX,
  CELL_BTN_INK,
  CELL_CHIP_BTN,
  CELL_CHIP_ICON,
  CELL_DIR_PATH,
  CELL_HEADER_INK_DIM,
  CELL_MENU_ITEM,
  CELL_DOT,
  CELL_HEADER_ZOOMABLE,
  CELL_INNER,
  CELL_TERM,
  DIR_TRUNCATE_FRONT,
} from "./cellChromeClasses";
import { CELL_STATUS, DOT_STATUS, HEADER_STATUS } from "./cellStatusClasses";
import { headerStatusStyleFor } from "./cellHeaderStyle";
import { mergeHeaderStatusColors } from "../../common/headerStatusColors";
import { globalHeaderStatusColors, globalHeaderStatusTint } from "../composables/headerStatusColors";
import { handoffTargets, pullLastTurn, pullSinceRelay, slotLabel, type HandoffTarget } from "../composables/useHandoff";
import { findPartner, isSendAction, runRelay, type RelayAction, type RelaySelf } from "../composables/useRelayActions";
import { gridSessionJump } from "../composables/gridSessionJump";
import { useRelayButton } from "../composables/useRelayButton";
import { dirApiUrl, dirKeyOf } from "../composables/dirAddress";
import { slotsChanged } from "../composables/slotsVersion";
import { relayButtonLabel } from "../composables/relayButtonLabel";
import { cellSendButton } from "../composables/cellSendButton";
import { menuPlacement } from "../composables/menuPlacement";
import { runOneExchange, liveCrossTalkDeps } from "../composables/useCrossTalk";
import { runRoundTable, liveRoundTableDeps, memberFromTarget, type TableMember } from "../composables/useRoundTable";
import { roundTableMessage } from "../composables/roundTableRules";
import RoundTableMenu from "./RoundTableMenu.vue";
import { outcomeMessage } from "../composables/exchangeRules";
import { worktreeFailureMessage, worktreeRequestFailure } from "./cellChromeRules";
import { isRecord } from "../../common/isRecord";
import { isSessionNameEvent, SESSION_NAME_CHANNEL } from "../../common/sessionNameChannel";
import { isUnknownArray } from "../../common/isUnknownArray";
import { jsonBody } from "../jsonBody";
import { fetchWithTimeout, SLOW_COMMAND_TIMEOUT_MS } from "../utils/fetchWithTimeout";
import { shouldCloseEndedCell } from "../../common/endedCellClose";
import { canStartTalk } from "./cellTalkStart";
import { connView, focus as focusTerminal, sendAttention } from "../composables/useTerminalConnections";
import ChatView from "./ChatView.vue";
import OfficeChatStart from "./OfficeChatStart.vue";
import OfficeChatExamples from "./OfficeChatExamples.vue";
import OfficeChatDrop from "./OfficeChatDrop.vue";
import { withRequest } from "./officeDropSuggestions";
import { useOfficeChatDrop } from "../composables/useOfficeChatDrop";
import { router } from "../router";
import { chatOfferedFor, chatStatusOf } from "./chatStop";
import { focusChatOnMount } from "./chatFocus";
import { enlargedMayStillTakeFocus, enlargedMayTakeFocus } from "../composables/sortEntrantFocus";
import {
  CHAT_DIALOG_OPEN,
  CHAT_MAY_BE_TYPED,
  CHAT_TYPED_NOT_SENT,
  CLEAR_BOX_AFTER_MS,
  chatInterruptPath,
  chatSendPath,
  type ChatSendOutcome,
} from "../../common/chatSend";
import { chatRemembered, rememberChat } from "./chatMode";
import { isGridScreen, officeMode } from "../composables/officeMode";
import { dropSentChatDraft, heldChatDraft, holdChatDraft } from "../composables/chatDrafts";
import { useDialogPeek } from "../composables/dialogPeek";
import { keysAreWithin } from "../composables/chatPeekWindow";
import { noteAgentRestarted } from "../composables/openQuestion";
import type { SessionExit } from "../composables/serverMessage";
import HostMark from "./HostMark.vue";
import RemoteHostGate from "./RemoteHostGate.vue";
import { afterBlurUnlessRefocused } from "../composables/afterBlurUnlessRefocused";
import { useRemoteCellActivity } from "../composables/useRemoteCellActivity";
import { useRemoteHostStatus } from "../composables/configuredRemoteHosts";
import { replyStatus } from "../composables/replyFilesRefresh";
import {
  activityKeyOf,
  cellActionAllowed,
  isRemoteHost,
  onThisMachine,
  REMOTE_CELL_DECLINE_EN,
  repoWritePath,
  sessionChannelOf,
  sessionDetailPath,
  sessionWritePath,
} from "./remoteCell";

// How long a handoff failure stays on the cell before it clears itself.
const ASK_MSG_MS = 4000;

const termRef = useTemplateRef<InstanceType<typeof TerminalView>>("termRef");
const copyCodeRef = useTemplateRef<InstanceType<typeof CopyCodeBlock>>("copyCodeRef");

// Clicking the header background zooms this cell (mirrors clicking the terminal body) —
// in the tiled grid and as a filmstrip thumbnail alike. Only the already-expanded cell
// stays inert (restore via the restore button). Header buttons keep their action.
function onHeaderClick(event: MouseEvent) {
  if (shouldZoomOnHeaderClick(event.target, props.expanded, props.hideExpand)) emit("toggle-expand");
}

// `expanded` reflects whether this cell is zoomed to fill the grid (parent owns
// the state). `initialSessionId` resumes a session on mount (reload restore).
// `initialCwd` is this cell's persisted working dir; `defaultCwd` is the server
// default used to prefill the launch form; `presets` are quick-pick dirs; `home`
// is the server home dir (to anchor the header path on ~).
const props = defineProps<
  GridCellProps & {
    // The grid cell's number: where it sits, which the grid assigns again on every read.
    uid: number;
    // The grid cell's own id: its terminal connection is filed under it (cellSlotKey.ts), so flipping
    // to an off-page tab detaches the view without reaping the PTY, and no other cell can take it.
    cellId: string;
    initialSessionId: string | null;
    // The user has just opened that session in this cell (gridTabs Cell.opened).
    opened?: boolean;
    initialCwd: string | null;
    // The persisted agent for this cell; absent (or "claude") resumes as a normal Claude session.
    initialAgent?: TerminalAgent | null | undefined;
    // The custom-agent entry this cell was launched from (#1414), when the pick came from OUTSIDE
    // the cell — the launch panel creates the cell already knowing which wrapper to run. Seeds the
    // Agent Picker below; `initialAgent` still says which CLI's arguments the wrapper is handed.
    initialCustomAgent?: string | null | undefined;
    // The provider/model the launch form picked, when the pick came from OUTSIDE the cell (the
    // launch panel, #1867). Seeds `launchChoice` below, which is what the connection reads.
    initialLaunchChoice?: LaunchChoice | null | undefined;
    // The account (second login) this cell's session runs on (#2215), restored with the cell or set
    // by the launch panel. Seeds `accountId` below.
    initialAccount?: string | null | undefined;
    // Start `initialAgent` in `initialCwd` on mount rather than opening the launcher form. Set by
    // the grid for a cell it already knows what to run — the phone's launch request (#831).
    autoStart?: boolean;
    defaultCwd: string | null;
    presets: CwdPreset[];
    // The saved directories could not be read at all — passed straight to the launch form, which
    // says so where the chips would be.
    configUnavailable?: boolean;
    // Configured launch commands (shell/codex/…) offered next to Claude in this launcher.
    launchers?: Launcher[];
    // The user's own ways of starting Claude Code, offered in this cell's Agent Picker (#1414).
    customAgents?: CustomAgent[];
    // Second logins for claude / codex (#2215), offered in the launch form and named in the header.
    accounts?: AgentAccount[];
    // Session ids open in other grid cells. Resuming one of them would detach that
    // cell, so the launcher flags such rows and confirms before opening.
    openSessionIds?: string[];
    // Dirs with a running session in another cell, so the launcher can tint preset
    // chips whose dir is already in use.
    openCwds?: string[];
    // Manual sort mode: show move buttons to swap this cell with its neighbour.
    reorderable?: boolean;
    // Set aside by the user (#992): sunk out of the way, still connected, still holding history.
    parked?: boolean;
    // The remote host this cell's terminal runs on (#3506), or null for this machine. See remoteCell.ts.
    remoteHost?: string | null;
    // How many files this cell's last reply names that the Files pane has not shown yet (#4065); the
    // grid passes it to the enlarged cell only, 0 elsewhere.
    replyFilesMark?: number;
  }
>();
const slotKey = computed(() => cellSlotKey(props.cellId));
const emit = defineEmits<
  GridCellEmits & {
    // `record-cwd`: auto-record a fresh launch's server-confirmed cwd as a preset.
    // `remove-preset`: drop a preset (its close button) from the shared list — value is the path.
    (e: "session" | "cwd" | "record-cwd" | "remove-preset", value: string): void;
    // `run` launches in THIS (empty) cell from the launcher; `runSpare` is the running
    // terminal's header menu, which must NOT replace the session — it runs in a new cell.
    (e: "run" | "runSpare", value: RunCommand): void;
    // The user picked a configured launcher (shell/codex/…) to run in this empty cell.
    (e: "launch", value: LaunchPick): void;
    // The agent chosen for this fresh launch, so the grid persists it.
    (e: "agent", value: AgentReport): void;
    // Set this cell aside, or bring it back. The grid owns the flag; this only asks.
    (e: "park", value: boolean): void;
    // The launch form's "try again" on a config that could not be read. Value-less: the shell owns
    // the read, this only asks for another one.
    //
    // `canvas`: the Mulmo menu put a deck on this cell's Canvas and it wants showing. The grid owns
    // the right pane; this only forwards the ask (#1948).
    (e: "retry-config" | "canvas"): void;
  }
>();

// `close` rather than a plain forward: this cell's may hold a live session, so it confirms first.
const { chromeProps, chromeEvents } = cellChromeBinding(props, emit, () => void close());

// A cell with a persisted session relaunches (resumes) on mount; otherwise it
// starts empty and lazy-launches when the user picks a dir and clicks Start.
const launched = ref(props.initialSessionId !== null);
const sessionId = ref<string | null>(props.initialSessionId);
// What the launch form's AGENT PICKER will start here. "shell" is one of its options and is a
// LAUNCHER, not an agent: the parent replaces this cell with a launcher cell, so it never becomes
// the `agent` below.
// Nothing to restore means the picker is choosing what to START, which is the one question the
// configured default answers; anything else here is reading a storage format where an absent agent
// means claude (src/components/cellLaunchAgent.ts has the full argument).
const opensOnDefault = opensOnConfiguredDefault({
  sessionId: props.initialSessionId,
  agent: props.initialAgent,
  customAgent: props.initialCustomAgent,
  autoStart: props.autoStart,
});
// What this cell was restored with, or null when there is nothing to restore and the configured
// default therefore decides. Following a late-arriving config, and declining to overwrite a choice
// already made, belong to the composable rather than to each control (Codex round 9).
const restoredPick = (): AgentPick | null => {
  if (opensOnDefault) return null;
  return isCustomAgentId(props.initialCustomAgent) ? customAgentPick(props.initialCustomAgent) : asTerminalAgent(props.initialAgent);
};
const { pick: pickedAgent, choose: choosePickedAgent } = launchAgentPick({ restored: restoredPick, committed: () => launched.value });
// The custom agent this cell was started from, or null for a built-in (#1414). It rides alongside
// `agent`, which stays "claude" for a custom one: a wrapper decides which command line starts
// Claude Code, not what the session IS — see common/customAgents.ts.
const customAgentId = computed<string | null>(() => customAgentIdOf(pickedAgent.value));
// The agent this cell runs (Claude by default). Fixed once launched; restored from the
// persisted cell on reload so a codex / antigravity cell reconnects to its WS endpoint.
// Derived from the picker so ONE pick drives both — two refs holding the same choice is the
// kind of pair that drifts. asTerminalAgent maps "shell" to claude, which nothing reads: a shell
// launch leaves this cell instead of running in it.
const agent = computed<TerminalAgent>(() => asTerminalAgent(pickedAgent.value));
const connectKey = ref(0);

// The directory this terminal runs in (shown in the header, sent to the server).
const cwd = ref<string | null>(props.initialCwd ?? props.defaultCwd);
// What this server may be asked about: the same values for a local cell, nothing for a remote one.
const isRemote = isRemoteHost(props.remoteHost);
const hostStatus = useRemoteHostStatus(props.remoteHost);
const localCwd = computed(() => onThisMachine(props.remoteHost, cwd.value));
// The reads a remote cell may make of its own directory, through the gateway (dirAddress.ts).
const dirKey = computed(() => dirKeyOf(props.remoteHost, cwd.value));
const localSession = computed(() => onThisMachine(props.remoteHost, sessionId.value));
// Per-directory overrides (<cwd>/.mulmoterminal.json): pins this cell's terminal
// palette and shows a project badge. Re-fetched when the effective cwd changes.
const { config: dirConfig, cellStyle } = useCellChrome(dirKey);
// Whether this cell IS the workspace, for the header badge. Same lexical comparison the launcher
// chip makes (`launchChips`), so a cell launched from the WORKSPACE chip is badged WORKSPACE.
const isWorkspace = computed(() => isSameDirPath(cwd.value, props.defaultCwd));
// What this cell is working on (PR + issue), for the `work` chip. Same directory, same kind of
// poll as the git status below.
const { item: workItem, refresh: refreshWorkItem, commentFailure } = useWorkItem(dirKey);
// "issueWorkComments is on and the issue is NOT being updated" (#1369). Outside the chip loop for
// the same reason as the tidy prompt below: it reports on a setting, not on the work.
const workCommentNotice = computed(() => visibleWorkCommentFailure(commentFailure.value));
// Activity timeline overlay (the header history button) — only meaningful for a Claude session.
const timelineOpen = ref(false);
// A small filmstrip thumbnail (some OTHER cell is zoomed): strip the header to the dir and close,
// and hide the second (terminal) header row.
//
// Not the cell the office's collection pane holds. The office keeps a conversation enlarged in the
// grid underneath, which would make every cell in that pane a thumbnail: too small to be the chat
// it is shown as there, and with no header to get back to the chat from the terminal.
const officePane = computed(() => officeMode.value && props.inCollectionPane === true);
const filmstrip = computed(() => isThumbnail(props) && !officePane.value);
// Live git status (branch/dirty/ahead·behind) for the header chip, which a thumbnail does not draw.
// `refreshGit` is called alongside loadDiff() so a finished turn's changes show immediately.
const { status: gitStatus, refresh: refreshGit } = useGitStatus(dirKey, filmstrip);
// The launch form's editable dir. Prefer this cell's persisted dir, then the most
// recent preset, then the server default. Both `presets` and `defaultCwd` arrive
// async from /api/config, so the watcher upgrades a still-pristine field once they
// load (cold-load / open-before-config) — it never clobbers the user's own edit.
// Never a remote cell's directory: the form lists sessions, scripts and worktrees for it from THIS server.
const dirInput = ref(preferredLaunchDir({ ...props, initialCwd: onThisMachine(props.remoteHost, props.initialCwd ?? null) }));
const dirTouched = ref(false); // true once the user types in / picks a dir
// Typing, a preset chip and the folder picker all report the dir the same way, so the "the user
// chose this one" flag is set in one place.
function onLaunchDir(dir: string) {
  dirInput.value = dir;
  dirTouched.value = true;
}
watch([() => props.presets, () => props.defaultCwd], () => {
  if (cwd.value === null && props.defaultCwd) cwd.value = props.defaultCwd;
  if (!shouldSyncLaunchDir({ hasInitialCwd: !!props.initialCwd, touched: dirTouched.value, launched: launched.value })) return;
  const preferred = preferredLaunchDir({ presets: props.presets, defaultCwd: props.defaultCwd });
  if (preferred && dirInput.value !== preferred) dirInput.value = preferred;
});

// Live activity for this session, from the "sessions" pub/sub channel.
const working = ref(false);
const waiting = ref(false);
// Background tasks the last turn left running (#3977): the cell reads as working while there are any.
const background = ref(0);
// The hook that set the current state ("Stop" | "Notification" | …). Splits `waiting`
// into done (Stop) vs blocked (Notification) — see activityStatus.
const activityEvent = ref<string | null>(null);
const lastPrompt = ref<string | null>(null);
// A cheap-model summary of the recent turns (issue #316). Preferred over lastPrompt in
// the header because a raw follow-up prompt goes stale ("ok") or context-dependent once
// the session is a back-and-forth. Null until the server generates/pushes one.
const aiTitle = ref<string | null>(null);
// The name the person gave with Claude Code's `/rename`. It outranks the AI title, and arrives with the
// detail fetch rather than the live push, so a push that omits it leaves it standing.
const customTitle = ref<string | null>(null);
const peerName = ref<string | null>(null);
// A claude registers itself a few seconds after its cell starts, so a fresh cell's first detail
// answer says nobody answers to the id yet, and the next ask would otherwise be the end of its
// first turn. Ask again a few times, spaced, and then stop: a claude that never registers (an
// older Claude Code) must not keep the busiest route busy.
const PEER_NAME_RETRY_MS = 4000;
const PEER_NAME_RETRIES = 3;
let peerRetriesLeft = PEER_NAME_RETRIES;
let peerRetryTimer: ReturnType<typeof setTimeout> | undefined;
// The user's own one-line note on this session (#1084). It outranks both of the above in the
// header: they say what the agent said, this says what the cell is FOR — the question six open
// cells stop answering. Null until the server pushes one.
const memo = ref<string | null>(null);
const memoEditing = ref(false);
const memoDraft = ref("");
// Which collection this chat was opened FROM (#2020), or null for every cell that was not. Read
// from the same /api/session/:id seed as the fields above rather than from the browser's own
// filing, so a reload, a second tab and a phone all show the same mark.
const collection = ref<SessionCollection | null>(null);

// Cumulative token usage for this session (from /api/session/:id, refreshed when a
// turn finishes). Null until first fetched.
const usage = ref<CellUsage | null>(null);

// The running model + current-turn context size (from /api/session/:id), for the
// model/context badge. Null until first fetched; model may be null with no assistant
// turn yet, which hides the badge.
const context = ref<CellContext | null>(null);

// Configurable row-1 info chips (GET /api/header `chips`). `null` = unconfigured ⇒ the default order/set
// below, so with no config the header is exactly as before. When configured, the built-ins listed here
// (git/diff/ctx/usage) render in that order — others are hidden — and custom chips render as text. `dir`,
// the project badge, the status dot/activity, and the row-2 tools timeline stay structural.
const { chips: headerChips, env: worktreeEnv } = useHeaderButtons({
  cwd: localCwd,
  session: localSession,
  agent,
  model: computed(() => context.value?.model ?? null),
});
// `env` is in the defaults and costs nothing to a project that declares no `worktreeEnv`: the
// chip renders nothing when there are no values, so this only shows up where it was asked for.
interface CellChipView {
  key: string;
  builtin: string | null;
  custom: { label: string; text: string } | null;
}
const cellChips = computed<CellChipView[]>(() => {
  const configured = headerChips.value;
  if (configured === null) return CELL_CHIP_IDS.map((id) => ({ key: `b-${id}`, builtin: id, custom: null }));
  const views: CellChipView[] = [];
  // Key by index so a config that repeats a built-in (sanitizeChips allows duplicates) can't collide.
  configured.forEach((chip, i) => {
    if (chip.kind === "custom") views.push({ key: `c-${i}`, builtin: null, custom: { label: chip.label, text: chip.text } });
    else if (isCellChipId(chip.id)) views.push({ key: `b-${i}-${chip.id}`, builtin: chip.id, custom: null });
  });
  return views;
});

const { subscribe, onReconnect } = usePubSub();
let unsubscribe: (() => void) | null = null;
let unsubscribeName: (() => void) | undefined;
let offReconnect: (() => void) | null = null;

interface ActivityMsg {
  id: string;
  working?: boolean;
  waiting?: boolean;
  event?: string | null;
  lastPrompt?: string | null;
  aiTitle?: string | null;
  memo?: string | null;
}
const isActivityMsg = (d: unknown): d is ActivityMsg => typeof d === "object" && d !== null && "id" in d;

// Bumped on every applied activity change. A seed (loadInitial) reads the state as of the
// moment it ASKED; a live push that lands while it is in flight is newer, so the seed must
// not overwrite it — the #620 race, scoped to one cell.
let activityGen = 0;
// Bumped by the pushes that say what the prompt is, "there is none" (null) included. Not all of them do.
let promptGen = 0;
// Bumped when the name changes under a detail read: a `/clear` ends the conversation it was given to,
// or the server says what it is now. The name a read began before that carries must not be applied.
let nameGen = 0;
// Seeds also overlap each other — mount racing a reconnect, or reconnect flaps. Only the
// newest may apply; an older one, even resolving last, describes a moment already overtaken.
let latestSeed = 0;
// The usage/context badges are filled from two async sources — a seed (loadInitial) and
// refreshUsage on turn end — so back-to-back turns can leave two /api/session reads in
// flight at once. Neither path bumps latestSeed for badges, so a stale read resolving last
// would clobber the newer numbers. This token makes the newest badge fetch win. (#620.)
let latestBadgeReq = 0;
function applyActivity(d: ActivityPush) {
  activityGen++;
  if (d.lastPrompt !== undefined) promptGen++;
  // `/clear` publishes an empty prompt (hook-routes.ts), and the name was given to the conversation
  // it ended. Waiting for the next fetch would leave the old name on an idle cell.
  if (d.lastPrompt === "") {
    nameGen++;
    customTitle.value = null;
  }
  const next = applyActivityPush(
    {
      working: working.value,
      waiting: waiting.value,
      background: background.value,
      event: activityEvent.value,
      lastPrompt: lastPrompt.value,
      aiTitle: aiTitle.value,
      memo: memo.value,
    },
    d,
  );
  working.value = next.working;
  waiting.value = next.waiting;
  background.value = next.background;
  activityEvent.value = next.event;
  lastPrompt.value = next.lastPrompt;
  aiTitle.value = next.aiTitle;
  // Not while the box is open: the push that lands as another tab saves would otherwise
  // overwrite the sentence being typed here, mid-word.
  if (!memoEditing.value) memo.value = next.memo;
}

// A cell whose model is still unknown asks again when a push says something changed. codex and agy
// file their logs under an id the agent mints AFTER the spawn, so the seed fetch at mount can only
// answer "nobody". agy's first hook publishes when it names the conversation, and where its hooks do
// not run its spawner publishes on the timing capture: either reaches this line. Claude is
// excluded: its badges come from the summary the route already folds, so a push adds nothing and
// this is the busiest route in the app. Self-limiting either way — once a model is known, it stops.
//
// Called from the PUSH path only, never from a seed: loadInitial applies activity BEFORE badges, so
// asking there would see `context` still empty and fire a second fetch for the answer already in
// its hand — on every non-claude cell, every load.
function refreshBadgesIfModelUnknown() {
  if (agent.value !== "claude" && !context.value?.model) void refreshUsage();
}

// This session's detail, or nothing to apply. Nothing covers three cases the callers all
// treat the same: the read failed (best-effort — pub/sub fills it in on the next event), the
// server refused, or the cell has since closed or switched session, in which case applying
// the answer would leak the old session's state into the new one.
//
// The cell's dir goes along so the server can read the transcript and report the session's
// most recent prompt rather than the bare id after a resume. It is read as a plain record: the
// endpoint answers the session's own fields and sends no `id`, so it is not an ActivityMsg.

// Reads the activity fields off an untrusted body while KEEPING the absent/null distinction
// applyActivityPush is built on: a key the server did not send must stay absent ("keep what is
// shown"), which is a different instruction from an explicit null ("there is none now").
function activityPushOf(d: Record<string, unknown>): ActivityPush {
  const push: ActivityPush = {};
  if (typeof d.working === "boolean") push.working = d.working;
  if (typeof d.waiting === "boolean") push.waiting = d.waiting;
  if (typeof d.background === "number") push.background = d.background;
  for (const key of ["event", "lastPrompt", "aiTitle", "memo"] as const) {
    const value = d[key];
    if (value === null || typeof value === "string") push[key] = value;
  }
  return push;
}

async function fetchSessionDetail(id: string): Promise<Record<string, unknown> | null> {
  try {
    // The agent goes along because the two header badges are read from ITS log, not Claude's
    // (#1465) — and grok's is partitioned by directory, so the cwd is part of that lookup too.
    // A remote cell asks the gateway, which reads the remote's own detail (#3506).
    const res = await fetchWithTimeout(sessionDetailPath(id, agent.value, cwd.value, props.remoteHost));
    if (!res.ok) return null;
    const data = await jsonBody(res);
    return id === sessionId.value ? data : null;
  } catch {
    return null;
  }
}

// Cleared rather than kept when the shape is wrong: the server always sends both
// (EMPTY_USAGE / EMPTY_CONTEXT when it has nothing to report), so an unrenderable one means
// something is actually broken — and a badge showing the previous turn's numbers as if they
// were current is the failure the guards exist to stop.
function applyBadges(data: Record<string, unknown>) {
  usage.value = isCellUsage(data.usage) ? data.usage : null;
  context.value = isCellContext(data.context) ? data.context : null;
}

// What the person named the conversation with `/rename`: a fact in the transcript, so every answer
// for this id carries the same one. An explicit null clears it (a cleared name or session); a body
// that does not carry the field leaves what is shown.
function applyCustomTitle(data: Record<string, unknown>) {
  if (data.customTitle === null || typeof data.customTitle === "string") customTitle.value = data.customTitle;
}

// What the other Claude Code sessions on this machine call this one (#3237), read off Claude Code's
// own registry by the route. It belongs to the PROCESS, which `/clear` leaves running, so it is
// applied whatever the clear generation says; an explicit null means no claude answers to this id.
function applyPeerName(data: Record<string, unknown>) {
  if (data.peerName === null || typeof data.peerName === "string") peerName.value = data.peerName;
  if (data.peerName !== null || agent.value !== "claude" || peerRetriesLeft === 0) return;
  peerRetriesLeft--;
  clearTimeout(peerRetryTimer);
  peerRetryTimer = setTimeout(() => void refreshUsage(), PEER_NAME_RETRY_MS);
}
onUnmounted(() => clearTimeout(peerRetryTimer));

async function loadInitial(id: string) {
  const seedId = ++latestSeed;
  peerRetriesLeft = PEER_NAME_RETRIES; // a new session gets its own tries
  clearTimeout(peerRetryTimer);
  const badgeReq = ++latestBadgeReq;
  const genBeforeFetch = activityGen;
  const nameGenBeforeFetch = nameGen;
  const promptGenBeforeFetch = promptGen;
  const data = await fetchSessionDetail(id);
  // A newer seed superseded this one while it was in flight: its answer is the current one,
  // so this stale snapshot applies neither activity nor badges.
  if (!data || seedId !== latestSeed) return;
  // A live push landed while we were fetching: it is newer than this snapshot, so keep it
  // and don't let a stale seed put the cell back to idle. Badges have no such push, so they
  // always refresh — unless a newer badge fetch has since superseded this one.
  const answer = activityPushOf(data);
  if (activityGen === genBeforeFetch) applyActivity(answer);
  // A push that said nothing of the prompt leaves this answer the newest there is on it.
  else if (promptGen === promptGenBeforeFetch && answer.lastPrompt !== undefined) lastPrompt.value = answer.lastPrompt;
  if (badgeReq === latestBadgeReq) {
    applyBadges(data);
    // The name is read off the transcript like the badges, and can change between two reads, so it
    // follows their token: an older read resolving late must not put a name back.
    if (nameGen === nameGenBeforeFetch) applyCustomTitle(data);
    applyPeerName(data);
  }
  // Not guarded by either token: it is a fact about how the session began, so every answer for
  // this id carries the same one and there is no older-vs-newer to lose.
  collection.value = asSessionCollection(data.collection);
}

// Refresh ONLY the token usage (not the live activity — that's pub/sub's job). Called
// when a turn finishes, so the badge reflects the just-completed turn.
async function refreshUsage() {
  const id = sessionId.value;
  if (!id) return;
  const badgeReq = ++latestBadgeReq;
  const nameGenBeforeFetch = nameGen;
  const data = await fetchSessionDetail(id);
  if (!data || badgeReq !== latestBadgeReq) return;
  applyBadges(data);
  if (nameGen === nameGenBeforeFetch) applyCustomTitle(data);
  applyPeerName(data);
}

// Canvas output this cell has produced that nobody has looked at. The grid is a TRIAGE board,
// so the drawing itself stays in the expanded view — but without a signal here, output on an
// un-expanded cell leaves no trace at all and is only discovered by expanding it. A count, not
// a preview: reading belongs in the pane.
//
// Counted from LIVE arrivals only, with no history replay: "unseen" means "since you last
// looked", and nine cells each fetching a session's stored results to compute a badge would
// cost more than the badge is worth.
//
// Deliberately NOT folded into the attention colours: an unread drawing is not the same as an
// agent blocked on a permission prompt, and letting it raise amber would spend the one signal
// that means "you are needed here".
const unseenCanvas = ref(0);
let unsubscribeCanvas: (() => void) | undefined;

function watchCanvasOutput(channel: string | null) {
  unsubscribeCanvas?.();
  unsubscribeCanvas = undefined;
  unseenCanvas.value = 0;
  if (!channel) return;
  unsubscribeCanvas = subscribe(channel, () => {
    // Already looking at it: arrivals land in a pane the user can see, so nothing is unseen.
    if (props.paneShown && props.rightPane === "canvas") return;
    unseenCanvas.value += 1;
  });
}
// A remote cell's drawings arrive from its host through the relay (#3506).
const canvasChannel = computed(() => (sessionId.value ? sessionChannelOf(props.remoteHost, sessionId.value) : null));
watch(canvasChannel, watchCanvasOutput, { immediate: true });
// Opening the pane on this cell clears the count — that IS having looked.
watch(
  () => props.paneShown && props.rightPane === "canvas",
  (looking) => {
    if (looking) unseenCanvas.value = 0;
  },
);

// A grok or muse cell has no turn to end, and neither has an agy cell where its hooks do not run
// (Windows). Claude publishes a Stop hook and codex has an activity tracker, so both re-read their
// badges the moment a turn settles; NOTHING calls setWorking for these, so a reading taken when the
// cell first asked is the only one it ever gets — `ctx 1%`
// for the rest of the session, which is worse than no reading at all. Nor does the push path save
// them: `refreshBadgesIfModelUnknown` needs an activity push, and these send none at turn boundaries
// (an agy watcher's capture publishes once, which cannot keep usage current). This is the substitute, and it is deliberately slow — per cell, per minute:
// agy pays one indexed sqlite row plus a 64 KB head read, grok two small JSON reads plus a fold
// resumed at the byte the last poll stopped on. Delete each the day its agent gets an activity
// tracker.
const UNTRACKED_BADGE_AGENTS = new Set(["antigravity", "grok", "muse"]);
const UNTRACKED_BADGE_POLL_MS = 60_000;
let badgePoll: ReturnType<typeof setInterval> | null = null;

// A remote cell's rows come from its host, relayed by the server (#3506); this server's own
// `sessions` channel never names its session.
if (isRemote && props.remoteHost) useRemoteCellActivity(props.remoteHost, sessionId, applyActivity);

onMounted(() => {
  unsubscribeName = subscribe(SESSION_NAME_CHANNEL, (d) => {
    if (isRemote || !isSessionNameEvent(d) || d.sessionId !== sessionId.value) return;
    nameGen++;
    customTitle.value = d.name;
  });
  unsubscribe = subscribe("sessions", (d) => {
    if (isRemote || !isActivityMsg(d) || d.id !== sessionId.value) return;
    applyActivity(d);
    refreshBadgesIfModelUnknown();
  });
  badgePoll = setInterval(() => {
    if (UNTRACKED_BADGE_AGENTS.has(agent.value) && sessionId.value) void refreshUsage();
  }, UNTRACKED_BADGE_POLL_MS);
  // A dropped socket misses the pushes sent while it was down, and this cell's status is
  // derived state that pub/sub only replays room membership for — not the missed events. So
  // on reconnect re-seed from the authoritative snapshot (guarded by activityGen), or a turn
  // that started during the outage stays showing idle until it ends.
  offReconnect = onReconnect(() => {
    if (sessionId.value) void loadInitial(sessionId.value);
  });
  if (sessionId.value) {
    void loadInitial(sessionId.value);
    void loadDiff(); // a resumed worktree cell shows its diff on restore
  }
});
onUnmounted(() => {
  unsubscribe?.();
  unsubscribeName?.();
  unsubscribeCanvas?.();
  offReconnect?.();
  if (badgePoll) clearInterval(badgePoll);
});

// Set when the user starts a FRESH session from the launcher, so the next server
// cwd report is recorded as a preset — but a reconnect/restore of an existing
// session (which also reports a cwd) is not, or the preset list would be rewritten
// in mount order on reload instead of reflecting what the user actually launched.
let recordNextCwd = false;

// Start a fresh session in `dir`. Optimistic display only; the persisted/displayed
// truth is the EFFECTIVE cwd the server confirms (onServerCwd), which may fall back.
function launchIn(dir: string | null) {
  cwd.value = dir;
  sessionId.value = null; // new session — the server generates the id
  connectKey.value++;
  launched.value = true;
  // BOTH halves. `agent` is "claude" for a custom pick, so reporting it alone reads to the grid as
  // "the user switched off the wrapper" — which is what silently dropped `customAgent` on the very
  // launch that was using it (codex + CodeRabbit, #1890).
  emit("agent", { agent: agent.value, customAgent: customAgentId.value, account: accountId.value });
  recordNextCwd = true;
  void loadDiff(); // no-op for a non-worktree dir
}
// The provider/model picked in the launch form, for the session this cell is about to
// start. Null — the usual case — means the directory's own default decides. Kept for the
// life of the cell so a relaunch in the same cell repeats the choice.
const launchChoice = ref<LaunchChoice | null>(props.initialLaunchChoice ?? null);
// The account the session starts on (#2215), or null for the default login. Kept for the life of the
// cell like the model choice, so a relaunch in the same cell repeats it. The server binds a session
// to its account when it first starts, so this only ever decides a NEW session.
const accountId = ref<string | null>(props.initialAccount ?? null);
// The rotation credential the server started this session's process on (#2919) — a different
// subscription from the cell beside it, in the same home, so it wears the same mark an account does.
const { tokenRotation } = useAppConfig();
// Read, never started here: the toolbar gauge polls, and a cell must not add a probe per token (#2954).
const { snapshot: rateLimitSnapshot } = useRateLimits();
const cellCredential = ref<CellCredential | null>(null);
const accountMarkLabel = computed(() => (accountId.value ? accountLabel(props.accounts ?? [], accountId.value) : (cellCredential.value?.label ?? null)));
const accountMarkDetail = computed(() => (accountId.value ? null : (cellCredential.value?.detail ?? null)));
// Only a cell rotation placed can be moved, and only to what the config offers (#2950).
const accountMarkChoices = computed(() =>
  accountId.value || isRemote ? [] : accountSwitchChoices(tokenRotation.value, cellCredential.value?.id ?? null, rateLimitSnapshot.value, Date.now()),
);

// Start what the Agent Picker picked, in `dir`. EVERY launch in the form goes through here: the
// picker decides for the dir field, for a preset chip, and for a worktree alike, and a rule
// that has to hold at three call sites belongs in one of them.
function startPickedAgent(dir: string | null) {
  if (pickedAgent.value === "shell") emit("launch", { launcher: shellLauncher(), cwd: dir });
  else launchIn(dir);
}

// The cell was opened with its agent and directory already decided (the phone's launch request),
// so start it rather than showing the launcher for someone at the desktop to press Start.
//
// On MOUNT, once — never a watcher on the prop. Closing a session returns this same component to
// the launch form without unmounting it (`teardown`), so a watcher would relaunch under the user.
onMounted(() => {
  if (props.autoStart && !launched.value && props.initialCwd) launchIn(props.initialCwd);
});

// Attach to a session the form listed, in the cwd those rows were fetched for (not the
// possibly-changed input).
//
// `resumeAgent` is what the session IS, which the row knows and the Agent Picker may disagree
// with: connecting a live codex id to /ws because the picker still says Claude runs the wrong
// endpoint against a real session. Both kinds of row send it — a worktree row, whose session may be
// any agent, and a resume row, which since #1417 lists the PICKED agent's own conversations rather
// than always Claude's. Absent (an older caller) leaves the pick alone.
function resumeSession({ id, cwd: dir, agent: resumeAgent, account }: { id: string; cwd: string | null; agent?: TerminalAgent; account?: string | null }) {
  // Another cell has it: the grid goes to that one, and this cell stays a launch form.
  if (id !== sessionId.value && props.openSessionIds?.includes(id)) {
    openCellAt(cellForPanelResume({ id, cwd: dir, account: account ?? null, ...(resumeAgent ? { agent: resumeAgent } : {}) }), slotKey.value);
    return;
  }
  // The login the row was found under — what the server runs it on, whatever the picker said.
  accountId.value = account ?? null;
  if (resumeAgent) {
    pickedAgent.value = resumeAgent;
    // A resumed session already exists; it was not started through a wrapper now, so the cell is
    // no longer running one whatever it was launched from.
    emit("agent", { agent: resumeAgent, customAgent: null, account: accountId.value });
  }
  cwd.value = dir;
  sessionId.value = id;
  connectKey.value++;
  launched.value = true;
  recordNextCwd = false; // resuming isn't a fresh launch — don't record its cwd
  void loadDiff(); // an already-idle worktree session shows its badge right away
}

// The server reports where the PTY actually runs (it may have rejected the
// requested dir). Adopt it as the truth — display and persist the effective cwd.
function onServerCwd(c: string) {
  cwd.value = c;
  // Only a user-initiated fresh launch records the dir as a preset chip — not a
  // reconnect/restore of an already-running session (see recordNextCwd).
  // A remote directory is not one to offer for a launch on this machine.
  if (recordNextCwd && !isRemote) emit("record-cwd", c);
  recordNextCwd = false;
  emit("cwd", c);
}

// "Bring another cell's last turn here": pull a sibling terminal's last completed
// exchange into THIS cell's input box, so the two agents can be pointed at each other's
// work without the user copying text between panes. Pulling rather than pushing keeps
// the click and the Enter in one place (#574). The source list is a snapshot taken when
// the menu opens, so it reflects what is connected right now.
const askMenuOpen = ref(false);
const askWrap = useTemplateRef<HTMLElement>("askWrap");
const askTargets = ref<HandoffTarget[]>([]);
const askMsg = ref<string | null>(null);
let askMsgTimer: ReturnType<typeof setTimeout> | null = null;

// Measured at OPEN, not bound to a CSS length: the menu hangs off a button partway down the
// screen, so "how tall may it be" is the space left beside that button, which no viewport unit
// knows (#2003 — a `100vh` cap still left Start below the fold on a bottom-row cell).
const askMenuUp = ref(false);
const askMenuMaxH = ref<number | null>(null);

// A snapshot, like the list itself: refreshed as the Tools menu opens, so its talk row appears
// only when there is someone to talk to.
function refreshAskTargets() {
  askTargets.value = handoffTargets(slotKey.value, props.home);
}
// Read from the slot, not kept here: the slot outlives this component, which the trip into and out of
// a collection pane remounts.
const talkStartable = computed(() => canStartTalk({ sessionId: sessionId.value, sessionEnded: connView.get(slotKey.value)?.sessionEnded ?? false }));
const talkAvailable = computed(() => talkStartable.value && askTargets.value.length > 0);
// An exchange and a round table wait on each seat's turn as this server sees it, so they seat only
// this machine's terminals; a remote one is handed turns through the rows above them (#3506).
const tableTargets = computed(() => (isRemote ? [] : askTargets.value.filter((target) => !target.source.host)));
const exchangeable = (target: HandoffTarget): boolean => !isRemote && !target.source.host;

function openAskMenu() {
  refreshAskTargets();
  askMenuOpen.value = true;
  // `askWrap` holds only absolutely positioned children, so its box is the header row's right end
  // whether or not the panel has rendered yet.
  const rect = askWrap.value?.getBoundingClientRect();
  // No rect (not laid out yet, or jsdom) leaves both unset, which is the pre-#2003 behaviour:
  // an unbounded menu is wrong, but a menu clamped to a height invented from nothing is worse.
  if (!rect) {
    askMenuUp.value = false;
    askMenuMaxH.value = null;
    return;
  }
  const placement = menuPlacement(rect, window.innerHeight);
  askMenuUp.value = placement.up;
  askMenuMaxH.value = placement.maxHeightPx;
}

function showAskMsg(msg: string) {
  askMsg.value = msg;
  if (askMsgTimer) clearTimeout(askMsgTimer);
  askMsgTimer = setTimeout(() => (askMsg.value = null), ASK_MSG_MS);
}

async function askCell(target: HandoffTarget) {
  askMenuOpen.value = false;
  const error = await pullLastTurn(target, slotKey.value);
  if (error) showAskMsg(error);
}

async function relayCell(target: HandoffTarget) {
  askMenuOpen.value = false;
  const error = await pullSinceRelay(target, slotKey.value, { cwd: cwd.value, host: props.remoteHost ?? null });
  if (error) showAskMsg(error);
}

// The send / bring cell actions (#3397). One partner in this directory or repo is acted on; several
// open the Talk menu to choose; none says so. After a send the partner comes forward with the
// keyboard, so the user reads what landed and presses Enter there.
const relaySelf = (session: string): RelaySelf => ({
  key: slotKey.value,
  source: { sessionId: session, cwd: cwd.value, agent: agent.value, ...(isRemote ? { host: props.remoteHost } : {}) },
});

function relayHere(action: RelayAction): boolean {
  if (!cellActionAllowed(props.remoteHost, action) || !talkStartable.value || !sessionId.value) return false;
  void relayWithPartner(action, relaySelf(sessionId.value));
  return true;
}

async function relayWithPartner(action: RelayAction, self: RelaySelf) {
  const pick = await findPartner(self.key, cwd.value, props.home, undefined, props.remoteHost ?? null);
  if (pick.kind === "none") return showAskMsg("No other agent terminal in this directory or repo");
  if (pick.kind === "choose") return openAskMenu();
  await finishRelay(action, self, pick.partner);
}

async function finishRelay(action: RelayAction, self: RelaySelf, partner: HandoffTarget) {
  const goThere = () => {
    if (isSendAction(action)) gridSessionJump.value?.goToSlot(partner.key);
  };
  const error = await runRelay(action, self, partner, goThere);
  if (error) showAskMsg(error);
}

// The cell's own send button (#3399): shown, without any config, while this cell can send and some
// partner is open, and named after the partner so the user learns the two can hand turns over.
const livePartners = useRelayButton(() => slotKey.value, cwd, props.remoteHost ?? null);
// This cell's part of what every cell's partner list reads: its session, directory and connection.
watch([sessionId, cwd, () => connView.get(slotKey.value)?.status], slotsChanged);
onUnmounted(() => void nextTick(slotsChanged));
const sendButton = computed(() => (cellSendButton.value && talkStartable.value ? relayButtonLabel(livePartners.value) : null));
const sendButtonText = computed(() => {
  const label = sendButton.value;
  if (label === null) return "";
  return label.kind === "one" ? label.name : t("tips.cell.sendButtonMany", { count: label.count });
});
const sendButtonTip = computed(() =>
  sendButton.value?.kind === "one" ? t("tips.cell.sendTurn", { name: sendButtonText.value }) : t("tips.cell.sendButtonManyTip"),
);

function sendFromMenu(target: HandoffTarget, action: RelayAction) {
  askMenuOpen.value = false;
  if (sessionId.value) void finishRelay(action, relaySelf(sessionId.value), target);
}

// Only ONE automation may type into terminals at a time. Both loops submit with pasteAndSubmit
// and both decide "is this reply ours" by correlating on the tail of what they sent — so two
// running together interleave their writes and each can take the other's turn as its own answer.
// They used to gate only on themselves, which left both orders reachable from this one menu
// (Codex review on #1456).
const automating = computed(() => exchanging.value || tableRunning.value);

// One automatic exchange: our turn goes out, their answer comes back, both submitted.
// `exchangeStop` is the only way a running exchange ends early, so it is also what the
// cell unmounting sets — a loop typing into terminals must not outlive its cell.
const exchanging = ref(false);
let exchangeStop = false;

function stopExchange() {
  exchangeStop = true;
}

async function exchangeWith(target: HandoffTarget) {
  askMenuOpen.value = false;
  if (!sessionId.value || !talkStartable.value || automating.value) return;
  exchanging.value = true;
  exchangeStop = false;
  const self = { key: slotKey.value, source: { sessionId: sessionId.value, cwd: cwd.value, agent: agent.value } };
  const { outcome } = await runOneExchange(
    self,
    target,
    liveCrossTalkDeps(() => exchangeStop),
  );
  exchanging.value = false;
  const message = outcomeMessage(outcome);
  if (message) showAskMsg(message);
}

// A round table: the same machinery as one exchange, run round N cells until the group says it is
// done or the budget runs out (#1456). `tableStop` is the only way a running table ends early, so
// it is what unmounting sets too — a loop typing into terminals must not outlive its cell.
const tableRunning = ref(false);
// The room the running table writes to, so the picker can offer to open it while it fills up.
const tableRoom = ref<string | null>(null);
let tableStop = false;

function stopTable() {
  tableStop = true;
}

// The menu deliberately stays OPEN: it is where both of the things you want next live — stop, and
// read the conversation as it fills up. It still closes on the next click outside.
async function startTable(targets: HandoffTarget[], budget: number, room: string) {
  if (!sessionId.value || !talkStartable.value || automating.value) return;
  tableRunning.value = true;
  tableRoom.value = room;
  tableStop = false;
  // The SAME label shape the other seats get. It was a bare `#0` while everyone else read
  // `#1 · codex · …/proj`, so the framing told codex "Also at the table: #0" and named something
  // the reader could not identify (seen in the first live run).
  const source = { sessionId: sessionId.value, cwd: cwd.value, agent: agent.value };
  const key = slotKey.value;
  const self: TableMember = { key, label: slotLabel({ key, ...source }, props.home), source };
  const { outcome, turnsTaken } = await runRoundTable(
    [self, ...targets.map(memberFromTarget)],
    room,
    budget,
    liveRoundTableDeps(() => tableStop),
  );
  tableRunning.value = false;
  showAskMsg(`${roundTableMessage(outcome)} · ${turnsTaken} turn${turnsTaken === 1 ? "" : "s"}`);
}

function onAskOutside(e: MouseEvent) {
  if (askWrap.value && !(e.target instanceof Node && askWrap.value.contains(e.target))) askMenuOpen.value = false;
}
watch(askMenuOpen, (open) => {
  if (open) document.addEventListener("mousedown", onAskOutside);
  else document.removeEventListener("mousedown", onAskOutside);
});
onUnmounted(() => {
  document.removeEventListener("mousedown", onAskOutside);
  tableStop = true;
  if (askMsgTimer) clearTimeout(askMsgTimer);
  exchangeStop = true; // never leave an exchange typing into terminals after this cell is gone
});

function teardown() {
  const id = sessionId.value; // clearCell nulls it
  termRef.value?.terminate();
  // Reap on the server over HTTP too — the WS `terminate` only reaches the server while
  // the socket is open, so a disconnected cell's close button would otherwise leave its tmux alive.
  // Not awaited, unlike the restart's: this cell is going back to its launch form either way.
  if (id) void reapSessionOnServer(id, props.remoteHost ?? null, true);
  clearCell();
}

// Reset the cell back to the empty launcher. The cell isn't remounted (stable key), so the
// dir/diff state is reset explicitly — otherwise the launch form would still show the closed
// session's directory.
function clearCell() {
  // FIRST, and here rather than only in onUnmounted: closing a cell does not unmount this
  // component — it goes back to the launch form — so an automation started from it would keep
  // polling and could submit another turn into the OTHER cells after the user closed this one
  // (Codex review on #1456). Both loops read their flag before every submit.
  exchangeStop = true;
  tableStop = true;
  // The cell goes back to its launch form and may hold a different session next: what was being
  // written to this one is not a message for that one.
  chatDraft.value = "";
  chatStoppedAt.value = null;
  launched.value = false;
  recordNextCwd = false; // drop any pending fresh-launch record from a torn-down session
  sessionId.value = null;
  working.value = false;
  waiting.value = false;
  background.value = 0;
  activityEvent.value = null;
  lastPrompt.value = null;
  aiTitle.value = null;
  customTitle.value = null;
  peerName.value = null;
  clearTimeout(peerRetryTimer);
  // The memo belongs to the SESSION, not to the cell — it stays on disk and comes back when that
  // session is resumed. What must not survive is showing it against whatever this cell runs next.
  memo.value = null;
  memoEditing.value = false;
  collection.value = null;
  usage.value = null;
  context.value = null;
  cwd.value = props.defaultCwd;
  dirInput.value = props.defaultCwd ?? "";
  dirTouched.value = false; // fresh launcher again — let a late preset sync re-prefill
  diff.value = null;
  diffOpen.value = false;
  closeConfirm.value = false;
  prMsg.value = null;
  emit("close");
  // The launch form is mounted fresh by the `v-else` this just switched back to, and reads its
  // own lists for the directory above on the way in.
}

// Restart the agent in this cell (#1918): end the session server-side, then point this same cell
// at the same session id again. The server has nothing live to attach to, so it spawns a NEW
// process and resumes the conversation from its transcript — which is what makes a changed MCP
// registration, config file or plugin take effect. Nothing about the cell changes.
//
// `connectKey++` rather than resumeSession(): that one is the launcher ATTACHING to a session
// someone picked from a list, and it re-emits the agent with `customAgent: null` — which would
// take a session started through a custom agent off its wrapper (a different model). Bumping the
// key retargets the slot with everything the cell already holds.
//
// No confirmation, even mid-turn: every way here is a deliberate pick — the Tools menu's entry, or
// a header button or shortcut the user put in their own config.
const restarting = ref(false);
const RESTART_FAILED_EN = "Couldn't end the old session, so nothing was restarted — try again, or close the cell.";
async function restart(): Promise<void> {
  await restartWith((id) => reapSessionOnServer(id, props.remoteHost ?? null));
}

// Move the session to the subscription picked on the account mark (#2950): the restart, with the
// server told which credential the new process is to run on.
async function switchSubscription(tokenId: string): Promise<void> {
  const id = sessionId.value;
  if (!id) return;
  // The subscriptions are this machine's; a remote agent runs on the other machine's own login.
  if (isRemote) return void termRef.value?.showHint(REMOTE_CELL_DECLINE_EN, "restart_alt");
  await restartWith((sessionToReap) => switchTokenOnServer(sessionToReap, tokenId));
}

async function restartWith(reap: (sessionId: string) => Promise<boolean>): Promise<void> {
  // A worktree removal is running or waiting to be confirmed — that flow owns the pty. A restart
  // never opens that dialog itself: it discards nothing, so there is nothing to confirm.
  if (restarting.value || closeConfirm.value || closeBusy.value !== null) return;
  restarting.value = true;
  const id = sessionId.value; // what this restart is FOR — the cell can move on while it runs
  // The reap is a round trip, and a cell can be closed and relaunched inside it. Whatever the
  // answer, it is then about a session this cell no longer holds: reconnecting would retarget the
  // REPLACEMENT (at worst one whose id the server has not sent yet, spawning a second session and
  // orphaning it), and the failure banner would tell a fresh agent that it was not restarted
  // (codex on #1920, both halves).
  const stale = (): boolean => !launched.value || sessionId.value !== id;
  try {
    const outcome = await restartSession(id, {
      reap,
      reconnect: () => {
        if (stale()) return;
        // The turn that was in flight died with the process; the resumed session publishes its own.
        working.value = false;
        waiting.value = false;
        background.value = 0;
        activityEvent.value = null;
        // So did the name other sessions messaged it by: it belongs to the process, and the
        // replacement registers under its own a few seconds in. Forget it, and ask again with the
        // fresh cell's tries, since the remount below is not a reconnect of the pub/sub socket and
        // re-seeds nothing by itself.
        peerName.value = null;
        clearTimeout(peerRetryTimer);
        peerRetriesLeft = PEER_NAME_RETRIES;
        // A Stop pressed just before the restart still owes its Ctrl-C, and the session id is the
        // same: it would land in the replacement process. The turn it was for ended with the old one.
        cancelClearBox();
        // And the replacement has not started yet, whatever the old process had reported: the chat
        // asks the host again, and holds its window onto the terminal open until it says so.
        // Under the key the chat looks the session up by: a remote cell can carry a local one's id (#4157).
        if (id) noteAgentRestarted(activityKeyOf({ session: id, remoteHost: props.remoteHost ?? undefined }) ?? id);
        connectKey.value++;
        void refreshUsage();
      },
    });
    // Nothing was reconnected and the old agent is probably still running, which looks identical to
    // a restart that worked. Say so over the terminal, where the header button's other failures go.
    if (outcome === "reap-failed" && !stale()) void termRef.value?.showHint(RESTART_FAILED_EN, "restart_alt");
  } finally {
    restarting.value = false;
  }
}

// What this cell does by itself, however it was asked — a header button, a shortcut, the palette —
// all through the grid (TerminalGrid.runCellAction). False when it cannot do it now (still on its
// launch form, not a Claude session, no one to talk to), so the caller can say so rather than
// leaving a button that silently does nothing. Wrapped in arrows: several are declared further down.
const SELF_ACTIONS: Record<CellSelfAction, () => boolean> = {
  "terminal-restart": () => startRestart(),
  "terminal-timeline": () => openTimeline(),
  "terminal-talk": () => openTalk(),
  "terminal-park": () => parkOrWake(),
  "terminal-copy-code": () => copyLastCode(),
  "terminal-insert-path": () => insertPickedPath(),
  "terminal-reveal": () => revealHere(),
  "terminal-voice": () => termRef.value?.toggleVoice() ?? false,
  "terminal-diff": () => openDiffIfAny(),
  "terminal-note": () => editNote(),
  "terminal-send-turn": () => relayHere("terminal-send-turn"),
  "terminal-send-since": () => relayHere("terminal-send-since"),
  "terminal-bring-turn": () => relayHere("terminal-bring-turn"),
  "terminal-bring-since": () => relayHere("terminal-bring-since"),
};
// Every one of them but set-aside needs the terminal itself: on the launch form there is no session,
// no prompt and no directory yet chosen, only the draft the form is showing. Stated as the rule
// rather than per action, because checking each one separately missed two of them in review.
const runCellAction = (action: CellSelfAction): boolean =>
  (launched.value || action === "terminal-park") && cellActionAllowed(props.remoteHost, action) && SELF_ACTIONS[action]();

function parkOrWake(): boolean {
  togglePark();
  return true;
}

// The diff chip's panel, where there is a chip: a worktree with something ahead or uncommitted.
function openDiffIfAny(): boolean {
  if (!showDiffBadge.value) return false;
  openDiff();
  return true;
}

function editNote(): boolean {
  if (!sessionId.value) return false;
  startMemoEdit();
  return true;
}

// The row-2 copy button's own copy; absent until a session exists, as the button is.
function copyLastCode(): boolean {
  if (!copyCodeRef.value) return false;
  void copyCodeRef.value.copyLastBlock();
  return true;
}

// The path menu's two items, with the same failure reports it gives.
function insertPickedPath(): boolean {
  void pickFileInto(slotKey.value, (message) => void termRef.value?.showHint(message, "folder_open"));
  return true;
}

function revealHere(): boolean {
  if (!cwd.value) return false;
  void revealDir(cwd.value, showAskMsg);
  return true;
}

function startRestart(): boolean {
  if (!launched.value || !sessionId.value) return false;
  void restart();
  return true;
}

function openTimeline(): boolean {
  if (!sessionId.value || agent.value !== "claude") return false;
  timelineOpen.value = true;
  return true;
}

function openTalk(): boolean {
  refreshAskTargets();
  if (!talkAvailable.value) return false;
  openAskMenu();
  return true;
}

onUnmounted(registerCellAction(slotKey.value, runCellAction));

// Closing a WORKTREE cell offers to keep or remove the room first (never silently
// discards uncommitted/unpushed work); other cells just tear down.
// "Its PR merged — tidy up?" (#1182). Offered rather than done: the close flow below already asks
// keep-or-remove and refuses to discard unsaved work, so this only has to get the user there.
const dismissedTidyPr = ref<number | null>(null);
const promptTidy = computed(() =>
  shouldPromptTidy({ phase: workItem.value.phase, pr: workItem.value.pr, isWorktree: isWorktreeCell.value, dismissedPr: dismissedTidyPr.value }),
);
const dismissTidy = () => (dismissedTidyPr.value = workItem.value.pr);

const closeConfirm = ref(false);
const closeChecking = ref(false); // refreshing dirty/ahead — the destructive action is held until it's accurate
const closeError = ref<string | null>(null);
const unsaved = computed(() => unsavedWork(diff.value));
const hasUnsaved = computed(() => unsaved.value.has);
const unsavedSummary = computed(() => unsaved.value.summary);

async function close() {
  if (!isWorktreeCell.value) {
    teardown();
    return;
  }
  // The keep/remove dialog is drawn inside this cell, so it has to be on screen first: closed from the
  // roster's menu or the keyboard, this cell can be parked off-screen or be a thumbnail.
  if (props.zoomed && !props.expanded) emit("toggle-expand");
  // The header's own close button is not covered by the overlay. Re-entering while a removal runs
  // would clear the error the removal is about to write.
  if (closeBusy.value !== null) return;
  closeError.value = null;
  closeConfirm.value = true;
  // Refresh dirty/ahead before the Remove button is enabled, so a fast click can't
  // discard work that became newly dirty/ahead since the last refresh.
  closeChecking.value = true;
  await loadDiff();
  closeChecking.value = false;
}

// The roster's ⋮ menu and the keyboard close through here too, so a worktree gets its dialog however
// the close was asked for.
defineExpose({ close });

// An agent that ended on its own (`/exit`, Ctrl+C) takes its cell with it (#3049), into the reopen
// list like a closed one. A crash stays (#3272). The server has ended the session already, and by the
// time this is heard another tab may be running it again, so nothing is asked to end.
function onTerminalExit(exitCode: number | null, session: SessionExit) {
  // A kept cell has no agent either, so an exchange or table it started must stop typing into the others.
  if (session.sessionEnded) {
    exchangeStop = true;
    tableStop = true;
  }
  if (!shouldCloseEndedCell({ ...session, exitCode, worktreeCell: isWorktreeCell.value })) return;
  termRef.value?.release();
  clearCell();
}

// Nothing dismisses the confirmation once the removal has started. The pty is terminated before the
// route is even called, so a dialog that closes here would claim the worktree was kept while it is
// being deleted — and would take its failure off the screen with it (Codex and CodeRabbit, #1550).
// Guarded in the shared function rather than on the button, because Escape reaches it too.
function cancelClose() {
  if (closeBusy.value !== null) return;
  closeConfirm.value = false;
  closeChecking.value = false;
  closeError.value = null;
}

// `git worktree remove` on a large repository takes seconds, and the confirmation stays on screen
// for all of them — so the button holds itself and says so, rather than terminating the pty and
// firing a second removal on the next impatient click (#1549's rule, same route).
const { busy: closeBusy, run: runCloseAction } = useBusyAction();
const REMOVE_KEY = "remove";

// `git worktree remove` runs for seconds on a large repository, and until #1551 the only thing
// saying so was a 12px label inside the dialog — the cell itself, header and all, went on looking
// live. This is what fades it and puts the spinner over it.
const removingWorktree = computed(() => closeBusy.value === REMOVE_KEY);

// The three things this one button is doing at any moment: waiting for an accurate dirty/ahead
// count, running the removal, or offering it.
const removeButtonLabel = computed(() => {
  if (closeChecking.value) return "Checking…";
  if (removingWorktree.value) return "Removing…";
  return hasUnsaved.value ? "Discard & remove" : "Remove worktree";
});

async function removeAndClose() {
  const dir = cwd.value;
  if (!dir) {
    teardown();
    return;
  }
  await runCloseAction(REMOVE_KEY, () => whileRemovingWorktree(slotKey.value, () => requestRemove(dir)));
}

async function requestRemove(dir: string) {
  closeError.value = null;
  termRef.value?.terminate(); // free the worktree dir first (Windows locks a process's cwd)
  try {
    const res = await fetchWithTimeout(
      repoWritePath(props.remoteHost, "/api/worktrees/remove", dir),
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ repoDir: dir, path: dir, deleteBranch: true, force: true }),
      },
      SLOW_COMMAND_TIMEOUT_MS,
    );
    if (res.ok) return teardown();
    closeError.value = `Couldn't remove the worktree: ${worktreeRequestFailure(await jsonBody(res), res.status)} — it may need manual cleanup.`;
  } catch {
    closeError.value = "Couldn't reach the server to remove the worktree.";
  }
}

// Esc dismisses the close confirmation (document-scoped: focus may be on the
// terminal, not the overlay), matching the diff panel's Escape handling.
function onCloseKey(e: KeyboardEvent) {
  if (e.key === "Escape") cancelClose();
}
watch(closeConfirm, (open) => {
  if (open) document.addEventListener("keydown", onCloseKey);
  else document.removeEventListener("keydown", onCloseKey);
});
onUnmounted(() => document.removeEventListener("keydown", onCloseKey));

// Adopt the server-assigned id (esp. for new sessions), bubble it up for
// persistence, and load its initial activity.
function onSession(id: string) {
  sessionId.value = id;
  emit("session", id);
  void loadInitial(id);
}

// ~-anchored, front-truncated path for the header (keeps the tail). For a managed
// worktree cell, show "⎇ <repo> (<task>)" instead — the managed path is just noise.
const dirDisplay = computed(() => formatCwd(cwd.value, props.home));
const headerDir = computed(() => {
  const wt = worktreeLabel(cwd.value);
  return wt ? `⎇ ${wt.repo} (${wt.task})` : dirDisplay.value;
});

// blocked (needs input) / done (finished, unreviewed) / working / idle — split from
// the server's working+waiting+event (see activityStatus).
const { t } = useI18n();
const status = computed<AttentionStatus>(() => activityStatus(working.value, waiting.value, activityEvent.value, background.value));
const inBackground = computed(() => workingInBackground(working.value, waiting.value, background.value));
// The Outputs menu re-reads when the reply is in, not when the background work after it ends.
const outputsAttention = computed(() => replyStatus({ status: status.value, inBackground: inBackground.value }));
const STATUS_CLASS = { blocked: "is-blocked", done: "is-done", working: "is-working", idle: "is-idle" } as const;

// Chat mode: the session shown as a conversation with an input box, drawn OVER the
// terminal rather than instead of it. The terminal stays mounted and connected underneath, so
// switching back shows the live screen with nothing to reattach. Remembered per cell, for the
// session it was turned on for (chatMode.ts): a new session in a reused cell number is a terminal.
const chatMode = ref(chatRemembered(props.uid, sessionId.value));
// The session's id can move under a chat that stays open (a restart, a cleared conversation).
watch(sessionId, (id) => {
  if (id && chatMode.value) rememberChat(props.uid, id);
});
// Office mode shows its one enlarged cell as a chat whatever that cell remembers, and "Terminal"
// there is a look at the terminal for now rather than a preference: nothing is stored, so the grid
// finds the cell as it was left and a reload of office mode comes back to the chat.
// The same for the cell under an open collection: asked about a collection, the office answers in
// a chat there too, not in the terminal the pane shows a developer.
const officeView = computed(() => officeMode.value && (props.expanded === true || officePane.value));
const officeTerminal = ref(false);
const chatWanted = computed(() => (officeView.value ? !officeTerminal.value : chatMode.value));
// A request put in the message box while the terminal is looked at (an example chosen in Documents
// or Collections, officeDocuments.ts) is there to be read and sent: the chat comes back with it.
// Nothing is written in the box while the terminal covers it, so text arriving is always a request.
watch(
  () => heldChatDraft(localSession.value),
  (text, before) => {
    if (officeTerminal.value && before === "" && text !== "") officeTerminal.value = false;
  },
);
// Leaving the chat is held until Stop's Ctrl-C has gone out (holdLeaveForStopCtrlC). The chat is what covers
// the terminal: with it gone the terminal can be clicked and typed into, and what is typed reaches
// the PTY ahead of that Ctrl-C — to be cleared by it, or interrupted by it. Holding the focus back
// was not enough, since a click focuses just as well. The wait lasts from the press until CLEAR_BOX_AFTER_MS after its answer.
let leaveChatAfterClear = false;
const chatToggledOn = ref(false);
// Not when a closed cell only handed it the place, nor when it came enlarged under a screen in front of the grid.
const enlargedByUser = ref(false);
watch(
  () => props.expanded,
  (expanded) => (enlargedByUser.value = expanded === true && enlargedMayTakeFocus(props.uid)),
  { immediate: true },
);
function setChatMode(on: boolean): void {
  if (!on && stopInFlight !== null) {
    leaveChatAfterClear = true;
    return;
  }
  leaveChatAfterClear = false;
  if (officeView.value) officeTerminal.value = !on;
  else {
    chatMode.value = on;
    rememberChat(props.uid, on ? sessionId.value : null);
  }
  // Held for the one render that mounts the chat, so only this mount counts as the user's.
  if (on) {
    chatToggledOn.value = true;
    void nextTick(() => {
      chatToggledOn.value = false;
    });
  }
  // Leaving the chat removes the element that had the focus, and nothing that focuses the terminal
  // runs: it was mounted all along. Without this the keyboard goes nowhere until the terminal is
  // clicked — including after "Open terminal", which is offered precisely so a prompt can be answered.
  if (!on) void nextTick(() => focusTerminal(slotKey.value));
}
// A chat message is typed by the HOST (common/chatSend.ts), which refuses it while the session waits
// on a dialog: the check has to be made at the moment of the write, and only the host is there.
// It types Stop in the same queue, so a message sent after Stop is written after Stop's Ctrl-C.
function chatSendRefusal(body: unknown): ChatSendOutcome {
  const reason = isRecord(body) ? body.reason : null;
  if (reason === CHAT_DIALOG_OPEN) return "dialog";
  if (reason === CHAT_MAY_BE_TYPED) return "lost";
  return reason === CHAT_TYPED_NOT_SENT ? "typed" : "failed";
}
async function sendChat(text: string): Promise<ChatSendOutcome> {
  const id = sessionId.value;
  if (id === null) return "failed";
  try {
    const res = await fetchWithTimeout(chatSendPath(id), { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text }) });
    const outcome = res.ok ? "sent" : chatSendRefusal(await res.json());
    // The view that sent it empties its own box, but this cell can be mounted anew while the send
    // is out (the collection pane taking it or giving it back), and Vue drops what a view that has
    // gone tells its parent. So the session's text is emptied from here, which still runs.
    if (outcome === "sent" || outcome === "typed") dropSentChatDraft(id, text);
    return outcome;
  } catch {
    // No answer, or one cut short: the host may have typed it.
    return "lost";
  }
}
// Escape is what interrupts a running turn in every agent TUI hosted here. The Ctrl-C that follows
// is for what Claude Code does when a turn is interrupted before it wrote anything: it puts the
// prompt BACK in its input box, where the chat cannot see it, and the next message is typed onto
// the end of it. One Ctrl-C empties the box — and, empty or not, arms Claude Code's "press again to
// exit" window, which typing does not disarm. The host types both keys in the queue its chat sends go
// through, so a message cannot reach the box before that Ctrl-C empties it, and it skips its own
// clearing Ctrl-C inside that window (server/session/ctrl-c-exit-window.ts).
/** The chat is what is on screen in place of the terminal. A thumbnail is too small to be one. */
// Only for an agent that reports its dialogs (chatStop.ts): a cell remembered as "chat" that now
// holds another agent shows its terminal.
// And only on this machine: the send is typed by the host the page talks to, and a remote cell's
// session is on another one.
const chatOffered = computed(() => sessionId.value !== null && !isRemote && chatOfferedFor(agent.value));
const chatShown = computed(() => chatWanted.value && chatOffered.value && !filmstrip.value);
// A dialog the chat cannot draw (a permission prompt, a plan approval) is answered through a window
// onto the terminal underneath (dialogPeek.ts). The terminal keeps reporting itself covered while
// it is open: uncovering it would clear the very flag that says a dialog is waiting, and the window
// would close on a prompt nobody had answered.
const chatDialogOpen = ref(false);
// The Changes panel is drawn over the chat, and the window would be drawn over the panel.
const diffOpen = ref(false);
// Null when the read failed: the panel is then not drawn, whatever `diffOpen` says.
const diff = ref<WorktreeDiffData | null>(null);
// Nothing has been said in the session yet: the same window stays open on whatever the agent
// started with, and the keys stay in the message box unless a dialog is reported too.
const chatStarting = ref(false);
const onTerminalNeeded = (why: "dialog" | "starting", on: boolean): void => {
  if (why === "dialog") chatDialogOpen.value = on;
  else chatStarting.value = on;
};
const cellInner = ref<HTMLElement | null>(null);
// What is drawn over the chat: the Changes panel and the close confirmation. The window would be
// drawn over them in turn, and the keys belong to whichever is open.
const chatCovered = computed(() => (diffOpen.value && diff.value !== null) || closeConfirm.value);
const peekFrame = useDialogPeek(
  slotKey.value,
  computed(() => chatShown.value && !chatCovered.value && (chatDialogOpen.value || chatStarting.value)),
  cellInner,
);
watch(chatShown, (shown) => {
  if (shown) return;
  chatDialogOpen.value = false;
  chatStarting.value = false;
});
// The keys go to the dialog as the window opens; ChatView takes them back when it closes.
// A tick later: ChatView sends a focus landing on the terminal back to its message box until it
// has been told the window is open, and it is told by the same change this watches.
//
// Only when the keyboard is this cell's to move (chatPeekWindow.ts `keysAreWithin`): a dialog in a
// tiled cell must not take the keys from another chat, or from a screen drawn over the grid, where
// the next Enter would answer a prompt nobody was looking at.
const takeKeysForDialog = (): void => {
  if (peekFrame.value !== null && !chatCovered.value && chatDialogOpen.value && keysAreWithin(cellInner.value)) focusTerminal(slotKey.value);
};
watch(
  () => peekFrame.value !== null && chatDialogOpen.value,
  (open) => {
    if (open && keysAreWithin(cellInner.value)) void nextTick(takeKeysForDialog);
  },
);
// The terminal under the chat reports itself as not viewed (Terminal.vue's `covered`), which is what
// lets a permission prompt surface as "blocked". The same report makes every finished turn "done,
// unread" — and in the enlarged cell that is false: the reply is in the chat the user is looking at.
// So it is marked read there, as the terminal would have marked it by being viewed. A tiled cell
// keeps the mark, as a tiled terminal does.
//
// Only a turn that ENDED is marked read. "Done" is also how a session the user marked unread by
// hand reads (MARKED_UNREAD_EVENT), and clearing that would undo the one thing they asked for.
//
// And only once the chat has SHOWN it (`displayed`): the transcript is read separately from the
// status, and a read that failed, or found a conversation it cannot draw, has shown nothing.
// Clearing the mark on the status alone would acknowledge a reply nobody saw.
//
// "Shown" also means nothing is drawn over the chat: the diff and the close confirmation both sit
// above it, and a reply read underneath one of them has not been seen.
// Nor is it seen behind a full-screen view. Files, Collections and the rest are drawn over the grid,
// which stays mounted underneath, so neither `expanded` nor anything local changes when one opens:
// the route is what says the grid is the screen in front.
const gridInFront = computed(() => isGridScreen(router.currentRoute.value.name));
// The office's collection pane is the other place a chat is looked at: it is drawn with the
// collection, in front, for as long as it holds the cell.
const chatInFront = computed(() => (props.expanded === true && gridInFront.value) || officePane.value);
const chatAttended = computed(() => chatShown.value && chatInFront.value && !diffOpen.value && !closeConfirm.value);
function onChatDisplayed(): void {
  if (chatAttended.value && status.value === "done" && isTurnEndEvent(activityEvent.value)) sendAttention(slotKey.value, false);
}
// The chat's message box, kept here: the view is unmounted while the terminal is shown, and a
// message half-written before going to answer a prompt there should still be in the box on return.
// The text itself is held by session (chatDrafts.ts), so it is there again when this cell is
// mounted anew for the collection pane, and so a request the office starts a chat with is in the
// box when the cell arrives.
// The box shows the session's text and nothing of its own, so text put there after this cell
// came up is shown too, in either order of arrival.
// By THIS machine's session only: the store is keyed by bare id, and a remote cell can carry a local
// one's (#4157). A remote cell's box is its own, as a cell with no session yet is.
const draftWithoutSession = ref("");
// A word being composed with an IME is in the box before the draft sees it. A box torn down or left
// mid-word may never say the word ended (imeComposition.ts), so leaving or closing the chat ends it.
const chatComposing = ref(false);
const officeDrop = useOfficeChatDrop(props.uid);
watch(chatShown, (shown) => {
  if (!shown) chatComposing.value = false;
});
const chatDraft = computed({
  get: () => (localSession.value === null ? draftWithoutSession.value : heldChatDraft(localSession.value)),
  set: (text: string) => {
    if (localSession.value === null) draftWithoutSession.value = text;
    else holdChatDraft(localSession.value, text);
  },
});
// The session's id arrives after the cell, or moves under a chat that stays open: what is in the
// box goes with it, and an empty box takes what is waiting for the session. At once, so the box
// never shows the new session's text and then the carried one.
watch(
  localSession,
  (id, was) => {
    const carried = was === null ? draftWithoutSession.value : heldChatDraft(was);
    if (was === null) draftWithoutSession.value = "";
    else holdChatDraft(was, "");
    if (carried === "") return;
    if (id === null) draftWithoutSession.value = carried;
    else holdChatDraft(id, carried);
  },
  { flush: "sync" },
);
// Stop was pressed in the chat and nothing has been sent since — kept here for the same reason.
const chatStoppedAt = ref<number | null>(null);
watch(sessionId, () => {
  chatStoppedAt.value = null;
});
// A new prompt, however it was submitted: the same reason as typing into the terminal, for the
// ways of sending that are not typing (a header button, a relay from another cell, the phone).
watch(lastPrompt, () => {
  chatStoppedAt.value = null;
});
let clearBoxTimer: ReturnType<typeof setTimeout> | null = null;
// The newest Stop, from the press until its Ctrl-C has gone out, which can be before the request is answered.
let stopInFlight: symbol | null = null;
/** Nothing is pending any more: the leave that was waiting for it goes ahead. */
function clearBoxSettled(): void {
  stopInFlight = null;
  clearBoxTimer = null;
  if (leaveChatAfterClear) setChatMode(false);
}
function cancelClearBox(): void {
  if (clearBoxTimer !== null) clearTimeout(clearBoxTimer);
  clearBoxSettled();
}
/** Whether the host typed Stop's Escape. A Stop that did not get there must not show the turn as
 *  stopped while the agent keeps working. */
async function interruptChat(): Promise<boolean> {
  const id = sessionId.value;
  if (id === null) return false;
  const thisStop = Symbol("stop");
  stopInFlight = thisStop;
  if (clearBoxTimer !== null) clearTimeout(clearBoxTimer);
  const isConfirmed = await fetchWithTimeout(chatInterruptPath(id), { method: "POST" }).then(
    (res) => res.ok,
    () => false,
  );
  // The host types the Ctrl-C that long after its Escape, and may when the Escape is not confirmed.
  if (stopInFlight === thisStop) clearBoxTimer = setTimeout(clearBoxSettled, CLEAR_BOX_AFTER_MS);
  return isConfirmed;
}
// The slot was pointed at another session, or the cell is going: the Ctrl-C has no box left to empty.
watch(sessionId, cancelClearBox);
onUnmounted(cancelClearBox);
const statusClass = computed(() => STATUS_CLASS[status.value]);
// The is-* class stays on the element as a state marker (the specs assert it); the styling that
// used to live in the .cell.is-* / .cell-header.is-* rules is in cellStatusClasses.ts.
const cellStatusClass = computed(() => CELL_STATUS[status.value]);
const headerStatusClass = computed(() => HEADER_STATUS[status.value]);
// The directory's header colours — computed here rather than taken from useCellChrome because only
// this cell's header background is REPLACED by a status tint, so what it paints depends on the
// status and on what the user configured for that status (common/headerStatusColors.ts).
//
// The global config is the fallback for each of the two KEYS, not for each status inside them: a
// directory that names any `headerStatusColors` replaces the global block entire, so the statuses
// it leaves out fall through to the theme rather than to the global entry for that status
// (mergeHeaderStatusColors states why, and a spec pins it).
const headerStyle = computed(() =>
  headerStatusStyleFor(status.value, {
    headerColor: dirConfig.value.headerColor,
    headerTextColor: dirConfig.value.headerTextColor,
    statusColors: mergeHeaderStatusColors(globalHeaderStatusColors.value, dirConfig.value.headerStatusColors),
    tint: dirConfig.value.headerStatusTint ?? globalHeaderStatusTint.value,
  }),
);
// Set aside, and not stopped waiting for an answer (see cellParked.ts). Enlarging it does NOT
// bring it back — that is how you look at a parked session without waking it.
const parked = computed(() => props.parked === true);
const sunk = computed(() => isCellSunk(parked.value, status.value));
// Both reasons the cell body is faded — set aside, and on its way out (#1551) — resolved to ONE
// class. Two opacity utilities on one element are settled by Tailwind's output order rather than
// by intent, which is the rule SUNK_CELL's own comment sets.
const fadedClass = computed(() => (sunk.value || removingWorktree.value ? SUNK_CELL : ""));
const togglePark = () => emit("park", !parked.value);
// Typing into it is the un-parking gesture. Guarded on `parked` so an awake cell does not ask the
// grid to rewrite its state on every keystroke.
const onTerminalInput = (): void => {
  if (parked.value) emit("park", false);
  // Typed into the terminal itself, so whatever happens next is not the turn the chat stopped. An
  // interrupted turn leaves `working` set, so a prompt submitted here need not change the status —
  // and the remembered Stop would then show the NEW turn as idle, with no Stop button of its own.
  chatStoppedAt.value = null;
};
const dotStatusClass = computed(() => DOT_STATUS[status.value]);
const burner = computed(() =>
  burnerOf({ sessionId: sessionId.value, status: status.value, inBackground: inBackground.value, ...effortOfView(connView.get(slotKey.value)) }),
);
const quiet = computed(() => hasGoneQuiet({ status: status.value, isAgent: true, isSilent: connView.get(slotKey.value)?.isSilent ?? false }));
// This session raised a notification nothing announced — the audio was still locked, or the row
// arrived as the page's first sighting and was swallowed as baseline (#1152). A ring on the dot
// rather than a new element: it has to be legible in a filmstrip thumbnail, and the header track
// is already full.
const { isMissed, acknowledge: acknowledgeMissed } = useMissedAttention();
// A remote session's mark is kept under its host as well, as the player records it (remoteAttention.ts).
const attentionId = computed(() => activityKeyOf({ session: sessionId.value, remoteHost: props.remoteHost ?? undefined }));
const missedNotify = computed(() => isMissed(attentionId.value));
const dotMissedClass = computed(() => (missedNotify.value ? "ring-2 ring-amber ring-offset-2 ring-offset-[var(--cell-header-bg,var(--bg-panel))]" : ""));
const plainStatusLabel = computed(() => t(inBackground.value ? CELL_BACKGROUND_KEY : CELL_STATUS_KEY[status.value]));
const statusLabel = computed(() => {
  const label = burner.value ? burnerLabel(burner.value, t) : plainStatusLabel.value;
  // Interpolated rather than concatenated: where the qualifier goes relative to the word is not
  // the same in every language, so the sentence has to be one message.
  return missedNotify.value ? t("status.cellMissedNotify", { label }) : label;
});
// Enlarging the cell IS the acknowledgement — the user is now looking at the session the mark
// was pointing them to. All three inputs are watched, not just the expand edge: a cell that is
// ALREADY enlarged can connect (or relaunch into) its session afterwards, and a notification can
// be suppressed for the session the user is currently staring at. Either would otherwise leave a
// ring pointing at the pane already on screen.
watch(
  () => [props.expanded, attentionId.value, missedNotify.value] as const,
  ([expanded, id, missed]) => {
    if (expanded && missed) acknowledgeMissed(id);
  },
  { immediate: true },
);
watch(status, (s) => emit("status", s), { immediate: true });

const headerText = computed(() => cellHeaderText(memo.value, customTitle.value, aiTitle.value, lastPrompt.value, sessionId.value));
// A memo displaces the AI title from the line, so the tooltip is where that title goes — losing
// it entirely would make the note cost information rather than add it. With no memo the tooltip
// is what it always was: the raw prompt, which the header abbreviates.
const headerTitleAttr = computed(() => cellHeaderTooltip(memo.value, customTitle.value, aiTitle.value, lastPrompt.value));

const memoInput = useTemplateRef<HTMLInputElement>("memoInput");

function startMemoEdit() {
  if (!sessionId.value) return; // a launcher cell has no session to hang a note on yet
  memoDraft.value = memo.value ?? "";
  memoEditing.value = true;
  void nextTick(() => memoInput.value?.select());
}

function cancelMemoEdit() {
  memoEditing.value = false;
}

// Enter here has to mean "confirm the IME candidate" while a conversion is open, or a note typed in
// Japanese is saved half-converted and the box closes on the first press with no way back (#1353).
const memoIme = useImeAwareEnter(() => void saveMemo());

// One plain `keydown` rather than Vue's `.enter` / `.escape` modifiers: the composable reads
// `event.key` itself, which is what the modifiers do — but binding them here would put the
// modifier's own `.prevent` ahead of the IME decision, and the whole point is that the decision
// comes first.
function onMemoKeydown(event: KeyboardEvent) {
  if (event.key === "Escape") {
    // Escape mid-composition drops the candidate. Closing the editor on it would throw away the
    // sentence the user is still writing, which is worse than the Enter case it mirrors.
    if (memoIme.isImeConfirmation(event)) return;
    event.preventDefault();
    cancelMemoEdit();
    return;
  }
  memoIme.onKeydown(event);
}

// Blur still saves — clicking away is the ordinary way to leave a text field. The composable's own
// blur only clears its composition state, so a stale "mid-composition" flag cannot outlive the box.
// A sort moving this tile blurs the box too and then gives focus back; that one keeps the box open.
function onMemoBlur() {
  memoIme.onBlur();
  afterBlurUnlessRefocused(memoInput.value, () => void saveMemo());
}

// Save, then let the server's answer win: it normalizes and caps, so what is shown here after a
// save is what a reload will show. Blur saves too — closing the box by clicking away is the
// ordinary way to leave a text field, and losing the sentence to it would be the bug.
async function saveMemo() {
  if (!memoEditing.value) return; // Enter or Escape already closed it; the blur that follows is not a second save
  const id = sessionId.value;
  memoEditing.value = false;
  if (!id) return;
  const text = normalizeMemo(memoDraft.value);
  if (text === (memo.value ?? "")) return; // unchanged — an append log should not grow for a no-op
  const previous = memo.value;
  memo.value = text || null;
  try {
    const res = await fetchWithTimeout(sessionWritePath(props.remoteHost, id, "memo"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text }),
    });
    if (!res.ok) throw new Error(`memo save failed: ${res.status}`);
    const data: unknown = await res.json();
    const saved = isRecord(data) ? data.memo : null;
    if (sessionId.value === id && typeof saved === "string") memo.value = saved || null;
  } catch {
    // Put back what the server still has, rather than leaving a note on screen that no other
    // tab — and no reload — will ever show.
    if (sessionId.value === id) memo.value = previous;
  }
}

// Per-cell token usage badge: ⇡ total input (fresh + cache) · ⇣ output generated.
const usageView = computed(() => usageBadge(usage.value));
const showUsage = computed(() => usageView.value.show);
const usageLabel = computed(() => usageView.value.label);
const usageTitle = computed(() =>
  usage.value
    ? t("tips.cell.tokens", {
        input: usage.value.inputTokens.toLocaleString(),
        cache: (usage.value.cacheReadTokens + usage.value.cacheCreationTokens).toLocaleString(),
        output: usage.value.outputTokens.toLocaleString(),
      })
    : "",
);

// Worktree diff (read-only): for a launched worktree cell, show how much the agent
// changed vs the base branch — a header badge (ahead/dirty) and a panel (changed
// files + patch). Refreshed when the agent pauses (the change set is then stable).
interface WorktreeDiffData {
  isWorktree: boolean;
  base: string | null;
  ahead: number;
  dirty: number;
  files: { path: string; additions: number; deletions: number; status: "changed" | "untracked" }[];
  patch: string;
  truncated: boolean;
}
// The diff arrives off /api/worktrees/diff; the badge and the overlay read every field, so a
// response that is missing one is treated as "no diff" rather than rendered with holes.
const isWorktreeDiffData = (value: unknown): value is WorktreeDiffData =>
  isRecord(value) &&
  typeof value.isWorktree === "boolean" &&
  (value.base === null || typeof value.base === "string") &&
  typeof value.ahead === "number" &&
  typeof value.dirty === "number" &&
  isUnknownArray(value.files) &&
  typeof value.patch === "string" &&
  typeof value.truncated === "boolean";

const isWorktreeCell = computed(() => worktreeLabel(cwd.value) !== null);
const showDiffBadge = computed(() => !!diff.value?.isWorktree && (diff.value.ahead > 0 || diff.value.dirty > 0));
let diffReq = 0;

async function loadDiff() {
  if (!launched.value || !isWorktreeCell.value || !cwd.value) {
    diffReq++; // invalidate any in-flight fetch so its (now stale) response can't land
    diff.value = null;
    diffOpen.value = false; // fully close — don't auto-reopen on a later worktree re-entry
    return;
  }
  const reqId = ++diffReq;
  try {
    const res = await fetchWithTimeout(dirApiUrl(dirKey.value ?? cwd.value, "/api/worktrees/diff"), undefined, SLOW_COMMAND_TIMEOUT_MS);
    if (reqId !== diffReq) return;
    const data = res.ok ? await jsonBody(res) : {};
    if (reqId !== diffReq) return;
    diff.value = isWorktreeDiffData(data) && data.isWorktree ? data : null;
  } catch {
    if (reqId === diffReq) diff.value = null;
  }
}

function openDiff() {
  diffOpen.value = true;
  prMsg.value = null;
  void loadDiff(); // refresh on open
}

// Outward-facing actions (push / open PR) for the worktree's branch. `prBusy`
// disables the buttons during a request; `prMsg` shows the result inline.
const prBusy = ref(false);
const prMsg = ref<string | null>(null);

// Ask the cell's own Claude session to commit the uncommitted changes (so it writes
// a sensible message). After it commits and settles, the working→idle watch
// refreshes the diff: `ahead` rises, `dirty` drops, and Push/PR light up.
const COMMIT_PROMPT = "Commit all current changes in this worktree with a concise, descriptive commit message.";
function commitViaClaude() {
  const delivered = termRef.value?.submitText(COMMIT_PROMPT);
  prMsg.value = delivered ? "Asked Claude to commit…" : "Couldn't reach the session";
}

// The refusal reason as the message table can use it. The response is untrusted JSON, so a
// non-string `reason` reads as absent and the caller shows the generic "Failed".
const reasonOf = (data: Record<string, unknown>): string | null => (typeof data.reason === "string" ? data.reason : null);

async function worktreeAction(endpoint: "push" | "pr"): Promise<Record<string, unknown> | null> {
  const dir = cwd.value;
  if (!dir || prBusy.value) return null;
  prBusy.value = true;
  prMsg.value = endpoint === "push" ? "Pushing…" : "Creating PR…";
  try {
    const res = await fetchWithTimeout(
      repoWritePath(props.remoteHost, `/api/worktrees/${endpoint}`, dir),
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ cwd: dir }),
      },
      SLOW_COMMAND_TIMEOUT_MS,
    );
    // jsonBody answers {} for a non-JSON / empty body (e.g. a 403 from the origin guard); an
    // empty answer must not leave the UI stuck on the optimistic "Pushing…" text.
    const data = await jsonBody(res);
    const empty = Object.keys(data).length === 0;
    if (empty) prMsg.value = res.status === 403 ? "Not allowed (origin)" : "Request failed";
    return empty ? null : data;
  } catch {
    prMsg.value = endpoint === "push" ? "Push failed" : "PR failed";
    return null;
  } finally {
    prBusy.value = false;
  }
}

async function pushBranch() {
  const data = await worktreeAction("push");
  if (data) prMsg.value = data.ok ? `Pushed ${data.branch}` : worktreeFailureMessage(reasonOf(data));
}

async function openPR() {
  const data = await worktreeAction("pr");
  if (!data) return;
  if (data.ok && typeof data.url === "string") {
    window.open(data.url, "_blank", "noopener,noreferrer");
    prMsg.value = data.via === "cli" ? "PR created" : "Opened PR page";
  } else {
    prMsg.value = worktreeFailureMessage(reasonOf(data));
  }
}

// Refresh when the agent transitions from working → settled: that's when the diff
// is stable and worth re-reading (avoids churn while it's actively editing), and the
// turn's token usage is final.
// Counted for the path menu, which re-asks the issue / PR counts on each.
const turnsEnded = ref(0);
watch(working, (now, prev) => {
  if (prev && !now) {
    void loadDiff();
    void refreshUsage();
    void refreshGit(); // branch/dirty may have changed (commit, checkout, edits)
    turnsEnded.value += 1;
    void refreshWorkItem(); // a turn that pushed or opened a PR changes what this cell is on
  }
});

// Re-read (or clear) the diff when the effective cwd changes — e.g. the server
// confirmed a fallback dir. loadDiff() clears it synchronously for a non-worktree
// dir, so the badge never lingers with a previous worktree's counts.
watch(cwd, () => loadDiff());

// Esc closes the diff panel. Listen at document scope while it's open: focus is
// usually on the badge or the terminal, so a handler on the panel element itself
// wouldn't reliably receive the keydown.
function onDiffKey(e: KeyboardEvent) {
  if (e.key === "Escape") diffOpen.value = false;
}
watch(diffOpen, (open) => {
  if (open) document.addEventListener("keydown", onDiffKey);
  else document.removeEventListener("keydown", onDiffKey);
});
onUnmounted(() => document.removeEventListener("keydown", onDiffKey));
</script>

<template>
  <div
    class="group/cell cell relative flex min-h-0 min-w-0 flex-col overflow-hidden rounded-md border bg-[var(--cell-bg,var(--bg-base))]"
    :class="[statusClass, cellStatusClass]"
    :style="cellStyle"
  >
    <!-- The sink rides on CELL_INNER, which already wraps every child including the header, so
         one property covers the whole cell. Opacity alone: the status branches own the borders,
         backgrounds and ink, and two utilities for one property are settled by Tailwind's
         output order rather than by intent. -->
    <!-- A worktree being deleted, over the WHOLE cell — a sibling of `.cell-inner` rather than a
         child, so it is not dimmed by the layer it is dimming, and so it reaches the header, which
         the close-confirm overlay inside never did. -->
    <div
      v-if="removingWorktree"
      data-testid="cell-removing"
      class="absolute inset-0 z-[30] flex flex-col items-center justify-center gap-2 bg-[color-mix(in_srgb,var(--bg-base)_70%,transparent)]"
      role="status"
      :aria-label="t('tips.cell.removingWorktree', { dir: headerDir })"
    >
      <span class="material-symbols-outlined animate-spin text-[30px] text-secondary" aria-hidden="true">progress_activity</span>
      <span class="max-w-full truncate px-3 font-sans text-[12px] text-secondary">Removing {{ headerDir }}…</span>
    </div>
    <!-- `inert` while the removal runs, not just faded: the veil above stops the mouse and nothing
         else, so Tab still walked into the header buttons and the terminal's own textarea behind
         it, and a screen reader still read a cell that is being deleted (Codex, #1552).
         `|| undefined` rather than the boolean — `inert` is Booleanish to Vue, so `false` reaches
         the DOM as inert="false", which is an inert element (the trap TerminalGrid's zoom-main
         hit on #1333). -->
    <div ref="cellInner" class="cell-inner" :class="[CELL_INNER, fadedClass]" :inert="removingWorktree || undefined">
      <template v-if="launched">
        <!-- Filmstrip thumbnail: the same roster header (CockpitHeader) — the dir colour is applied
           regardless of status (status is the dot + badge), so a thumbnail reads as its directory
           the way the roster row does. Expand/close go in its trailing slot. -->
        <CockpitHeader
          v-if="filmstrip"
          class="cell-header flex-none border-b"
          :class="[statusClass, expanded ? '' : `is-zoomable ${CELL_HEADER_ZOOMABLE}`]"
          :status="status"
          :in-background="inBackground"
          :burner="burner"
          :still="sunk"
          :quiet="quiet"
          :agent="agent"
          :cwd="cwd"
          :home="home"
          :header-color="dirConfig.headerColor"
          :header-text-color="dirConfig.headerTextColor"
          :icon-url="dirConfig.iconUrl"
          :collection="collection"
          @click="onHeaderClick"
        >
          <span class="cell-actions" :class="CELL_ACTIONS">
            <CockpitRowMenu
              v-if="rowMenu"
              v-bind="rowMenu"
              axis="horizontal"
              @move="(dir) => emit('move', dir)"
              @attention="(waiting) => emit('attention', waiting)"
              @park="(on) => emit('park', on)"
              @close="close"
            />
            <CellChromeButtons v-bind="chromeProps" close-only v-on="chromeEvents" />
          </span>
        </CockpitHeader>
        <!-- Row 1 — the CELL (normal grid / expanded): what it is (dir + git + model/token + what
           it's doing) and what you can do to the cell itself (reorder / expand / park / close).
           Row 2 — the embedded terminal's header, via its slot — is the SESSION: everything that
           acts on the agent running inside. The split is scope, not info-vs-action: row 2 is gone
           entirely on a filmstrip thumbnail, so anything a cell needs whether or not it holds a
           live session has to be here.
           Row 1 has two design languages, both deliberate: CELL_BTN for the cell controls pinned
           right, and CELL_CHIP_BTN for the pressable chips in the info track (canvas unread, diff,
           the note pencil) — those are sized like the chips they sit among so a cell with a note
           is exactly as tall as one without.
           Inert under office mode's chat, which is drawn over this row too: its buttons would
           otherwise take the Tab key where nobody can see them. -->
        <div
          v-else
          class="cell-header flex h-[34px] flex-none items-center gap-2 border-b px-2"
          :class="[statusClass, headerStatusClass, expanded ? '' : `is-zoomable ${CELL_HEADER_ZOOMABLE}`]"
          :style="headerStyle"
          :inert="(officeView && chatShown) || undefined"
          @click="onHeaderClick"
        >
          <!-- All the info lives in one shrinkable, clipping track. The chips (badge / git /
             model / tokens / custom) don't shrink, so without this they would overflow and
             push the actions past the cell's `overflow: hidden` edge — the buttons must
             stay reachable no matter how much a dir's config crams in here.
             Full height, and padded on the left, so the clip leaves the missed ring around the burner whole. -->
          <div data-testid="cell-header-main" class="-ml-1 flex min-w-0 flex-auto items-center gap-2 self-stretch overflow-hidden pl-1">
            <!-- Leading the row, ahead of the status dot: this is the browser-tab position, and a
                 project icon is read the way a favicon is — you find the tab by its picture before
                 you read anything. Everything after it says what the cell is DOING; the icon says
                 which project it is, and that is the first question. -->
            <DirIcon :src="dirConfig.iconUrl" />
            <BurnerMark v-if="burner" class="cell-dot" :class="[statusClass, dotMissedClass]" :burner="burner" :still="sunk" :label="statusLabel" />
            <span v-else class="cell-dot" :class="[CELL_DOT, statusClass, dotStatusClass, dotMissedClass]" :data-tip="statusLabel" />
            <QuietMark v-if="quiet" :class="CELL_HEADER_INK_DIM" />
            <!-- After the dot, not instead of the picture before it: the icon says which PROJECT,
                 this says which COLLECTION, and a chat started from one runs in the workspace — so
                 replacing it would leave the row unable to say where the agent is standing. Kept
                 on the filmstrip thumbnail too (the CockpitHeader above), unlike the info chips
                 below, because it is identity rather than status. -->
            <CollectionMark :collection="collection" />
            <HostMark v-if="remoteHost" :host="remoteHost" />
            <AccountMark v-if="launched" :label="accountMarkLabel" :detail="accountMarkDetail" :choices="accountMarkChoices" @switch="switchSubscription" />
            <!-- The path is NOT here any more — it is the lead item on row 2 (see the
               `header-lead` template below). It had `min-w-[16ch]`, a floor of roughly a third of
               this track, and once it hit that floor the only thing left that could shrink was the
               note. This row is what you scan across nine cells; the path is what you read about
               the one in front of you, and row 2 is 34px away, not hidden. -->
            <!-- Info (dir badge / git / diff / model / tokens) is dropped on a filmstrip
               thumbnail, leaving only dir + what it's doing + a zoom button. -->
            <template v-if="!filmstrip">
              <DirBadge :name="dirConfig.name" :color="dirConfig.badgeColor" :workspace="isWorkspace" />
              <!-- Unread Canvas output. Same chip vocabulary as the branch / context / token
                   chips beside it, deliberately: this is one more thing to triage at a glance,
                   not a new kind of alert. Clicking expands the cell with the pane open. -->
              <button
                v-if="unseenCanvas > 0"
                type="button"
                data-testid="cell-canvas-chip"
                class="gap-1"
                :class="CELL_CHIP_BTN"
                :data-tip="t('tips.cell.canvasUnread', { count: unseenCanvas })"
                :aria-label="t('tips.cell.canvasUnreadAria', { count: unseenCanvas })"
                @click.stop="emit('open-canvas')"
              >
                <span :class="CELL_CHIP_ICON" aria-hidden="true">draw</span>{{ unseenCanvas }}
              </button>
              <!-- Outside the chip loop on purpose: a prompt rather than a configurable chip, so it
                   appears whether or not the user kept the `work` chip. -->
              <CellTidyPrompt v-if="promptTidy && workItem.pr !== null" :pr="workItem.pr" @tidy="close()" @dismiss="dismissTidy()" />
              <WorkCommentNotice v-if="workCommentNotice" :failure="workCommentNotice" @dismiss="dismissWorkCommentFailure(workCommentNotice)" />
              <template v-for="chip in cellChips" :key="chip.key">
                <GitBranchChip v-if="chip.builtin === 'git'" :status="gitStatus" :hide-dirty="isWorktreeCell" />
                <WorkItemChip v-else-if="chip.builtin === 'work'" :item="workItem" />
                <WorktreeEnvChip v-else-if="chip.builtin === 'env'" :values="worktreeEnv" />
                <PeerNameChip v-else-if="chip.builtin === 'peer'" :name="peerName" />
                <button
                  v-else-if="chip.builtin === 'diff' && showDiffBadge && diff"
                  type="button"
                  data-testid="cell-wt-badge"
                  class="gap-1.5"
                  :class="CELL_CHIP_BTN"
                  :data-tip="t('tips.cell.viewChanges', { base: diff.base ?? t('tips.cell.baseBranch') })"
                  @click="openDiff"
                >
                  <span v-if="diff.ahead > 0" data-testid="wt-ahead" class="text-accent">+{{ diff.ahead }}</span>
                  <span v-if="diff.dirty > 0" data-testid="wt-dirty-count" class="text-[var(--warn-text,#e0a030)]">●{{ diff.dirty }}</span>
                </button>
                <ModelContextBadge
                  v-else-if="chip.builtin === 'ctx' && context"
                  :agent="agent"
                  :model="context.model"
                  :context-tokens="context.contextTokens"
                  :context-window="context.contextWindow"
                />
                <span
                  v-else-if="chip.builtin === 'usage' && showUsage"
                  data-testid="cell-usage"
                  class="flex-none whitespace-nowrap font-mono text-[10px] tracking-[0.02em]"
                  :class="CELL_HEADER_INK_DIM"
                  :data-tip="usageTitle"
                  >{{ usageLabel }}</span
                >
                <span
                  v-else-if="chip.custom"
                  data-testid="cell-hdr-chip"
                  class="flex-none whitespace-nowrap rounded-full border border-border px-1.5 py-px text-[10px]"
                  :class="CELL_HEADER_INK_DIM"
                  :data-tip="chip.custom.label || chip.custom.text"
                  >{{ chip.custom.text }}</span
                >
              </template>
            </template>
            <!-- The user's note REPLACES the AI title here rather than adding a row: the header
               keeps one height whatever a cell is doing, and the title it displaced is still in
               the tooltip. -->
            <input
              v-if="memoEditing"
              ref="memoInput"
              v-model="memoDraft"
              data-testid="cell-memo-input"
              class="min-w-0 flex-auto rounded border border-accent bg-input px-1 py-px font-sans text-[12px] text-fg focus:outline-none"
              type="text"
              :maxlength="MEMO_MAX_LENGTH"
              placeholder="What is this session for?"
              :aria-label="t('tips.cell.noteInput')"
              spellcheck="false"
              @click.stop
              @keydown="onMemoKeydown"
              @compositionstart="memoIme.onCompositionStart"
              @compositionend="memoIme.onCompositionEnd"
              @blur="onMemoBlur"
            />
            <span
              v-else
              data-testid="cell-prompt"
              class="min-w-0 flex-auto truncate font-sans text-[12px] text-[var(--cell-header-fg,var(--text-secondary))]"
              :data-tip="headerTitleAttr"
              >{{ headerText }}</span
            >
            <!-- One of the info track's pressable chips (CELL_CHIP_BTN), like the canvas and diff
               badges above: sized like the chips beside it rather than like a header action, so a
               cell with a note is exactly as tall as one without. The ink is the one thing it does
               NOT share — accent once a note exists, so the pencil says whether there is one to
               read when the note itself is scrolled out of a narrow header. -->
            <button
              v-if="sessionId && !memoEditing"
              type="button"
              data-testid="cell-memo-edit"
              :class="[CELL_CHIP_BTN, memo ? 'text-accent' : 'text-dim']"
              :data-tip="memo ? t('tips.cell.editNote') : t('tips.cell.addNote')"
              :aria-label="memo ? t('tips.cell.editNote') : t('tips.cell.addNote')"
              @click.stop="startMemoEdit"
            >
              <span :class="CELL_CHIP_ICON" aria-hidden="true">edit_note</span>
            </button>
          </div>
          <!-- The cell's own controls — reorder, expand/restore, park, close — stay on row 1 and
             OUTSIDE the info track, so they're always pinned top-right. They act on the CELL
             (where it sits in the grid, how big it is, whether it lives), not on the session
             inside it, which is what separates them from row 2's actions; that is also why they
             survive when there is no session. Reorder before the chrome buttons, which is the
             order the command and launcher cells already use (CellShell). No `.stop`:
             shouldZoomOnHeaderClick already ignores a click inside a button. -->
          <span class="cell-actions" :class="CELL_ACTIONS">
            <button
              v-if="reorderable"
              class="cell-btn"
              :class="CELL_BTN"
              :data-tip="t('tips.cell.moveLeft')"
              :aria-label="t('tips.cell.moveTerminalLeft')"
              @click="emit('move', -1)"
            >
              <span class="material-symbols-outlined" aria-hidden="true">chevron_left</span>
            </button>
            <button
              v-if="reorderable"
              class="cell-btn"
              :class="CELL_BTN"
              :data-tip="t('tips.cell.moveRight')"
              :aria-label="t('tips.cell.moveTerminalRight')"
              @click="emit('move', 1)"
            >
              <span class="material-symbols-outlined" aria-hidden="true">chevron_right</span>
            </button>
            <CellChromeButtons
              v-bind="chromeProps"
              :can-park="true"
              :parked="parked"
              :panes-hidden="isRemote"
              :session-on-host="isRemote"
              :timeline-available="!!sessionId && agent === 'claude'"
              :library-available="!!localSession && agent === 'claude'"
              :restart-available="launched && !!sessionId"
              :talk-available="talkAvailable"
              v-on="chromeEvents"
              @toggle-park="togglePark"
              @open-timeline="timelineOpen = true"
              @open-library="sessionId && libraryViewOpen({ session: sessionId, cwd })"
              @open-talk="openAskMenu"
              @tools-opening="refreshAskTargets"
              @restart-agent="restart"
            />
            <!-- Zero-width anchor at the row's right end: the talk panel, the running exchange's stop
                 and the status line hang from here, under the Tools menu that opens the panel.
                 `-ml-1` takes back the row's `gap-1`, which an empty child would otherwise add. -->
            <span v-if="sessionId" ref="askWrap" class="relative -ml-1 inline-flex flex-none">
              <!-- Bounded and scrollable, like every other dropdown here (MulmoMenu / RunMenu /
                   SkillMenu). This one was the exception, and it holds TWO lists that grow with the
                   grid — one row per other terminal here, and one seat per terminal in the round
                   table below — so at 20 cells it stood 1750px tall with nothing scrollable, and
                   Start sat a thousand pixels below the window (#2003).
                   The lists inside do the scrolling, so the controls under them (turns, room,
                   Start) stay put instead of scrolling away with the rows they act on. The
                   container scrolls too — `overflow-y-auto`, not `overflow-hidden` — because the
                   controls are `flex-none` and a short enough menu cannot shrink to hold them:
                   with `hidden` they were CLIPPED, which is the reported bug again at any height
                   under ~250px. Scrolling is the graceful failure; clipping is the original one. -->
              <div
                v-if="askMenuOpen"
                data-testid="cell-ask-menu"
                class="absolute right-0 z-20 flex min-w-[180px] flex-col overflow-y-auto rounded-md border border-border bg-panel p-1 shadow-[0_6px_18px_rgba(0,0,0,0.35)]"
                :class="askMenuUp ? 'bottom-full mb-1' : 'top-full mt-1'"
                :style="askMenuMaxH === null ? undefined : { maxHeight: `${askMenuMaxH}px` }"
                @keydown.escape="askMenuOpen = false"
              >
                <!-- A floor of about one row, not `min-h-0`: a flex child that may shrink below its
                     content will shrink to ZERO in a short menu, and a list with no height is a list
                     nobody can click. Shrinking is still what gives the max-height its room — this
                     only stops it going all the way. -->
                <div v-if="askTargets.length" data-testid="cell-ask-list" class="flex min-h-[2.5rem] flex-col overflow-y-auto">
                  <div v-for="target in askTargets" :key="target.key" class="flex items-center gap-1">
                    <button
                      type="button"
                      data-testid="cell-ask-item"
                      class="flex-1"
                      :class="CELL_MENU_ITEM"
                      :data-tip="t('tips.cell.bringTurn', { name: target.label })"
                      @click="askCell(target)"
                    >
                      {{ target.label }}
                    </button>
                    <button
                      type="button"
                      data-testid="cell-relay-item"
                      :aria-label="t('tips.cell.relaySinceAria', { name: target.label })"
                      class="cursor-pointer rounded-[4px] border-none bg-transparent px-1.5 py-1.5 font-sans text-[12px] text-dim hover:bg-hover hover:text-fg"
                      :data-tip="t('tips.cell.relaySince')"
                      @click="relayCell(target)"
                    >
                      <span class="material-symbols-outlined" aria-hidden="true">playlist_add</span>
                    </button>
                    <button
                      type="button"
                      data-testid="cell-send-turn-item"
                      :aria-label="t('tips.cell.sendTurn', { name: target.label })"
                      class="cursor-pointer rounded-[4px] border-none bg-transparent px-1.5 py-1.5 font-sans text-[12px] text-dim hover:bg-hover hover:text-fg"
                      :data-tip="t('tips.cell.sendTurn', { name: target.label })"
                      @click="sendFromMenu(target, 'terminal-send-turn')"
                    >
                      <span class="material-symbols-outlined" aria-hidden="true">send</span>
                    </button>
                    <button
                      type="button"
                      data-testid="cell-send-since-item"
                      :aria-label="t('tips.cell.sendSinceAria', { name: target.label })"
                      class="cursor-pointer rounded-[4px] border-none bg-transparent px-1.5 py-1.5 font-sans text-[12px] text-dim hover:bg-hover hover:text-fg"
                      :data-tip="t('tips.cell.sendSince')"
                      @click="sendFromMenu(target, 'terminal-send-since')"
                    >
                      <span class="material-symbols-outlined" aria-hidden="true">forward_to_inbox</span>
                    </button>
                    <button
                      v-if="exchangeable(target)"
                      type="button"
                      data-testid="cell-exchange-item"
                      :aria-label="t('tips.cell.exchangeTurnAria', { name: target.label })"
                      class="cursor-pointer rounded-[4px] border-none bg-transparent px-1.5 py-1.5 font-sans text-[12px] text-dim hover:bg-hover hover:text-fg disabled:cursor-default disabled:opacity-40"
                      :disabled="automating"
                      :data-tip="t('tips.cell.exchangeTurn')"
                      @click="exchangeWith(target)"
                    >
                      <span class="material-symbols-outlined" aria-hidden="true">swap_horiz</span>
                    </button>
                  </div>
                </div>
                <p v-if="!askTargets.length" class="m-0 px-2 py-1.5 font-sans text-[12px] text-dim">No other terminal to read</p>
                <RoundTableMenu
                  v-if="tableTargets.length"
                  :targets="tableTargets"
                  :self-label="`#${uid}`"
                  :running="tableRunning"
                  :room="tableRoom"
                  :busy="automating"
                  @start="startTable"
                  @stop="stopTable"
                />
              </div>
              <button
                v-if="exchanging"
                type="button"
                data-testid="cell-exchange-stop"
                :aria-label="t('tips.cell.stopExchange')"
                class="absolute right-0 top-full z-20 mt-1 cursor-pointer whitespace-nowrap rounded-md border border-border bg-panel px-2 py-1.5 font-sans text-[12px] text-secondary shadow-[0_6px_18px_rgba(0,0,0,0.35)] hover:text-fg"
                @click="stopExchange"
              >
                <span class="material-symbols-outlined" aria-hidden="true">swap_horiz</span> exchanging — stop
              </button>
              <p
                v-else-if="askMsg"
                data-testid="cell-ask-msg"
                role="status"
                class="absolute right-0 top-full z-20 m-0 mt-1 whitespace-nowrap rounded-md border border-border bg-panel px-2 py-1.5 font-sans text-[12px] text-dim shadow-[0_6px_18px_rgba(0,0,0,0.35)]"
              >
                {{ askMsg }}
              </p>
            </span>
          </span>
        </div>
        <TimelineOverlay :session-id="sessionId" :cwd="cwd" :host="remoteHost ?? null" :open="timelineOpen" @close="timelineOpen = false" />
        <RemoteHostGate :remote-host="remoteHost" :status="hostStatus">
          <TerminalView
            ref="termRef"
            class="cell-term"
            :class="CELL_TERM"
            :persist-key="slotKey"
            :session-id="sessionId"
            :opened="opened || sessionId !== initialSessionId"
            :connect-key="connectKey"
            :cwd="cwd"
            :agent="agent"
            :custom-agent="customAgentId"
            :account="accountId"
            :remote-host="remoteHost ?? null"
            :launch="launchChoice"
            :hide-header="filmstrip"
            :expanded="expanded"
            :zoomed="zoomed"
            :covered="chatShown"
            :conversation-openable="conversationOpenable === true && sessionId !== null && hasTranscriptReader(agent)"
            dev-terminal
            run-menu
            :attention="outputsAttention"
            :path-menu-picker="!filmstrip"
            @session="onSession"
            @input="onTerminalInput"
            @cwd="onServerCwd"
            @credential="(credential) => (cellCredential = credential)"
            @run="(cmd) => emit('runSpare', cmd)"
            @canvas="emit('canvas')"
            @open-conversation="emit('open-transcript')"
            @exit="onTerminalExit"
          >
            <!-- Row 2 — actions on the SESSION, gathered onto the terminal's header row beside the
             ones Terminal.vue puts there itself (Run, Skills, the configured header buttons,
             voice). Anything that acts on the cell rather than on what is running inside it
             belongs on row 1 with expand/close. -->
            <!-- Row 2's LEAD — where this cell IS, and everything you might want to do with that
             place. It replaces five always-visible icons (`reveal` / `pick-file` / `files` / `terminal`
             / `gh`, ex-DEFAULT_BUTTONS) and the GitHub button that stood beside them: all of them answered
             "do something with this directory", the question the path itself asks, and `reveal` was
             literally the path's own click. Occasional navigations do not each deserve a permanent
             icon in a tiled cell. The menu itself is CellPathMenu, shared with every cell type. -->
            <template #header-lead>
              <!-- The menu's other items act on this machine, so a remote cell's path only opens its Files pane. -->
              <button
                v-if="isRemote"
                type="button"
                data-testid="cell-dir"
                class="cell-dir flex min-w-0 flex-auto cursor-pointer items-center border-0 bg-transparent p-0 text-left font-mono text-[11px]"
                :class="CELL_HEADER_INK_DIM"
                :data-tip="t('tips.cell.remoteBrowseFiles', { path: cwd ?? '' })"
                @click="emit('open-files')"
              >
                <span class="min-w-0" :class="DIR_TRUNCATE_FRONT"
                  ><span class="cell-dir-path" :class="CELL_DIR_PATH">{{ headerDir }}</span></span
                >
              </button>
              <CellPathMenu
                v-else
                :cwd="cwd"
                :label="headerDir"
                :slot-key="slotKey"
                layout="lead"
                :turns-ended="turnsEnded"
                @open-files="emit('open-files')"
                @reveal-failed="showAskMsg"
                @insert-failed="(message) => void termRef?.showHint(message, 'folder_open')"
              />
            </template>
            <template #header-actions>
              <button
                v-if="(replyFilesMark ?? 0) > 0"
                type="button"
                class="cell-btn h-[26px] gap-0.5 px-1.5 text-[12px]"
                :class="[CELL_BTN_BOX, CELL_BTN_INK]"
                data-testid="cell-reply-files"
                :data-tip="t('tips.cell.replyFiles', { count: replyFilesMark })"
                :aria-label="t('tips.cell.replyFiles', { count: replyFilesMark })"
                @click="emit('open-files')"
              >
                <span class="material-symbols-outlined text-[16px]" aria-hidden="true">attach_file</span>
                <span>{{ replyFilesMark }}</span>
              </button>
              <CopyCodeBlock
                v-if="sessionId"
                ref="copyCodeRef"
                :class="CELL_BTN"
                :session-id="sessionId"
                :cwd="cwd"
                :agent="agent"
                :host="remoteHost ?? null"
              />
              <button
                v-if="sendButton"
                type="button"
                class="cell-btn h-[26px] gap-1 px-1.5 text-[12px]"
                :class="[CELL_BTN_BOX, CELL_BTN_INK]"
                data-testid="cell-send-btn"
                :data-tip="sendButtonTip"
                :aria-label="sendButtonTip"
                @click="relayHere('terminal-send-turn')"
              >
                <span class="material-symbols-outlined text-[16px]" aria-hidden="true">send</span>
                <span>{{ sendButtonText }}</span>
              </button>
              <button
                v-if="chatOffered"
                type="button"
                class="cell-btn"
                :class="CELL_BTN"
                data-testid="cell-chat-btn"
                :data-tip="chatWanted ? t('tips.cell.chatHide') : t('tips.cell.chatShow')"
                :aria-label="chatWanted ? t('tips.cell.chatHide') : t('tips.cell.chatShow')"
                :aria-pressed="chatWanted"
                @click="setChatMode(!chatWanted)"
              >
                <span class="material-symbols-outlined" aria-hidden="true">{{ chatWanted ? "terminal" : "chat" }}</span>
              </button>
              <!-- Row 2, away from close (#2353): the launch panel on this directory, with the agent to
                 pick — which the path menu's "New terminal here", a plain shell, cannot offer. -->
              <button
                class="cell-btn"
                :class="CELL_BTN"
                data-testid="cell-new-here-btn"
                :data-tip="t('tips.cell.newHere')"
                :aria-label="t('tips.cell.newHere')"
                @click="emit('new-here')"
              >
                <span class="material-symbols-outlined" aria-hidden="true">add</span>
              </button>
            </template>
          </TerminalView>
        </RemoteHostGate>
        <!-- Over the terminal, below the diff: the terminal keeps running underneath, and a thumbnail
             is too small to be a conversation. -->
        <ChatView
          v-if="chatShown"
          v-model:draft="chatDraft"
          v-model:stopped-at="chatStoppedAt"
          :attended="chatAttended"
          :focus-on-mount="focusChatOnMount({ expanded: enlargedByUser && enlargedMayStillTakeFocus(uid), toggledByUser: chatToggledOn })"
          class="absolute inset-x-0 bottom-0 z-[14]"
          :class="officeView ? 'top-0' : 'top-[34px]'"
          :session-id="sessionId"
          :cwd="cwd"
          :host="remoteHost ?? null"
          :status="chatStatusOf(status, working)"
          :send="sendChat"
          :peek="peekFrame !== null"
          :peek-bottom="peekFrame ? peekFrame.top + peekFrame.height : null"
          :panel-over="chatCovered"
          :interrupt="interruptChat"
          @displayed="onChatDisplayed"
          @compositionstart="chatComposing = true"
          @compositionend="chatComposing = false"
          @focusout="chatComposing = false"
          v-on="officeView ? officeDrop.handlers : {}"
          @terminal-needed="onTerminalNeeded"
          @terminal="setChatMode(false)"
        >
          <!-- In the office a conversation about a document begins with what the one before it left
               off with (OfficeChatStart.vue); one with nothing said offers examples (OfficeChatExamples.vue).
               A chosen example takes the focus to the box: the button that put it there is gone. -->
          <template v-if="officeView" #start="{ startedAt, empty, focusInput }">
            <OfficeChatStart :session-id="sessionId" :started-at="startedAt" />
            <OfficeChatExamples
              :empty="empty && !chatComposing"
              :draft="chatDraft"
              @start="
                (request: string) => {
                  chatDraft = request;
                  focusInput();
                }
              "
              @choose="officeDrop.choose()"
            />
          </template>
        </ChatView>
        <!-- A file dropped on the office chat, or chosen, is put into the workspace (OfficeChatDrop.vue). -->
        <OfficeChatDrop v-if="chatShown && officeView" :drop="officeDrop" @start="(request: string) => (chatDraft = withRequest(chatDraft, request))" />
        <!-- The frame around the terminal window opened for a dialog. The terminal itself is lifted
             above the chat by dialogPeek.ts; this only marks where it is and takes no clicks. -->
        <div
          v-if="peekFrame"
          data-testid="chat-dialog-peek"
          class="pointer-events-none absolute z-[21] rounded-sm ring-2 ring-accent"
          :style="{ top: `${peekFrame.top}px`, left: `${peekFrame.left}px`, width: `${peekFrame.width}px`, height: `${peekFrame.height}px` }"
        >
          <span
            class="absolute left-0 rounded-sm bg-accent px-2 py-0.5 font-sans text-[11px] font-semibold text-base"
            :class="peekFrame.top < 28 ? 'top-full mt-0.5' : 'bottom-full mb-0.5'"
          >
            {{ chatDialogOpen ? t("chatView.answerHere") : t("chatView.sessionStart") }}
          </span>
        </div>
        <div
          v-if="diffOpen && diff"
          data-testid="cell-diff"
          class="absolute inset-x-0 bottom-0 top-[34px] z-[15] flex flex-col overflow-hidden border-t border-t-border bg-base"
        >
          <div class="flex flex-none items-center gap-2 border-b border-b-border bg-panel px-2 py-1.5">
            <span class="font-sans text-[12px] font-semibold text-fg">Changes vs {{ diff?.base ?? "base" }}</span>
            <span class="flex-auto font-sans text-[11px] text-dim">{{ diff?.ahead ?? 0 }} ahead · {{ diff?.dirty ?? 0 }} uncommitted</span>
            <button class="cell-btn" :class="CELL_BTN" :data-tip="t('tips.cell.closeDiff')" :aria-label="t('tips.cell.closeDiff')" @click="diffOpen = false">
              <span class="material-symbols-outlined" aria-hidden="true">close</span>
            </button>
          </div>
          <div v-if="diff && diff.files.length" class="max-h-[35%] flex-none overflow-y-auto border-b border-b-border px-2 py-1">
            <div v-for="f in diff.files" :key="f.path" data-testid="cell-diff-file" class="flex items-baseline gap-2 py-px font-mono text-[11px]">
              <span class="min-w-0 flex-auto text-secondary" :class="DIR_TRUNCATE_FRONT"
                ><span :class="CELL_DIR_PATH">{{ f.path }}</span></span
              >
              <span v-if="f.status === 'untracked'" data-testid="df-new" class="flex-none text-[#3fae6b]">new</span>
              <span v-else class="flex-none">
                <span class="text-[#3fae6b]">+{{ f.additions < 0 ? "bin" : f.additions }}</span>
                <span class="text-err-text">−{{ f.deletions < 0 ? "bin" : f.deletions }}</span>
              </span>
            </div>
          </div>
          <pre
            v-if="diff && diff.patch"
            data-testid="cell-diff-patch"
            class="m-0 flex-auto overflow-auto whitespace-pre p-2 font-mono text-[11px] leading-[1.45] text-secondary [tab-size:2]"
            >{{ diff.patch }}</pre>
          <p v-if="diff && diff.truncated" class="m-0 p-2 font-sans text-[11px] text-dim">Diff truncated — open the worktree to see the rest.</p>
          <p v-if="diff && !diff.files.length" class="m-0 p-2 font-sans text-[11px] text-dim">No changes yet.</p>
          <div class="flex flex-none items-center gap-2 border-t border-t-border bg-panel px-2 py-1.5">
            <button
              data-testid="cell-diff-btn"
              class="inline-flex cursor-pointer items-center gap-1 rounded-md border border-border bg-elevated px-3 py-1 font-sans text-[12px] text-secondary enabled:hover:bg-hover enabled:hover:text-fg disabled:cursor-not-allowed disabled:opacity-50"
              :disabled="prBusy || working || (diff?.dirty ?? 0) === 0"
              :data-tip="(diff?.dirty ?? 0) === 0 ? t('tips.cell.commitNothing') : working ? t('tips.cell.commitWait') : t('tips.cell.commitAsk')"
              @click="commitViaClaude"
            >
              <span class="material-symbols-outlined" aria-hidden="true">check</span> Commit
            </button>
            <button
              data-testid="cell-diff-btn"
              class="inline-flex cursor-pointer items-center gap-1 rounded-md border border-border bg-elevated px-3 py-1 font-sans text-[12px] text-secondary enabled:hover:bg-hover enabled:hover:text-fg disabled:cursor-not-allowed disabled:opacity-50"
              :disabled="prBusy || (diff?.ahead ?? 0) === 0"
              :data-tip="(diff?.ahead ?? 0) === 0 ? t('tips.cell.pushCommitFirst') : 'git push -u origin'"
              @click="pushBranch"
            >
              <span class="material-symbols-outlined" aria-hidden="true">arrow_upward</span> Push
            </button>
            <button
              data-testid="cell-diff-btn"
              class="inline-flex cursor-pointer items-center gap-1 rounded-md border border-border bg-elevated px-3 py-1 font-sans text-[12px] text-secondary enabled:hover:bg-hover enabled:hover:text-fg disabled:cursor-not-allowed disabled:opacity-50"
              :disabled="prBusy || (diff?.ahead ?? 0) === 0"
              :data-tip="(diff?.ahead ?? 0) === 0 ? t('tips.cell.prCommitFirst') : t('tips.cell.prOpen')"
              @click="openPR"
            >
              <span class="material-symbols-outlined" aria-hidden="true">open_in_new</span> Open PR
            </button>
            <span v-if="prMsg" data-testid="cell-diff-msg" class="min-w-0 flex-auto truncate font-sans text-[11px] text-dim">{{ prMsg }}</span>
          </div>
        </div>
        <!-- Replaced, not faded, while the removal runs: every control in here is already disabled
             by then, and a dialog of dead buttons is noise where the spinner above is an answer. It
             comes BACK with the failure if the removal fails — which is what the dismissal guards
             below exist to protect (#1550). -->
        <div
          v-if="closeConfirm && !removingWorktree"
          data-testid="cell-close-confirm"
          data-covers="cell"
          class="absolute inset-0 z-[25] flex items-center justify-center bg-[color-mix(in_srgb,var(--bg-base)_82%,transparent)] p-4"
          role="dialog"
          aria-modal="true"
          :aria-label="t('tips.cell.closeWorktree', { dir: headerDir })"
        >
          <div class="flex max-w-[320px] flex-col gap-2.5 rounded-lg border border-border bg-panel p-4 shadow-[0_8px_24px_rgba(0,0,0,0.4)]">
            <p class="m-0 font-sans text-[13px] font-semibold text-fg">Close {{ headerDir }}</p>
            <template v-if="!closeError">
              <p v-if="hasUnsaved" data-testid="ccx-warn" class="m-0 font-sans text-[12px] text-[var(--warn-text,#e0a030)]">
                {{ unsavedSummary }} will be discarded if you remove the worktree.
              </p>
              <p v-else class="m-0 font-sans text-[12px] text-dim">Keep the worktree to reuse it later, or remove it.</p>
              <div class="flex flex-wrap gap-1.5">
                <!-- Held during a removal: by then the pty is gone and the branch is being
                     deleted, so "keep" is a promise this cannot make. -->
                <button
                  data-testid="ccx-keep"
                  class="cursor-pointer rounded-md border border-accent bg-elevated px-3 py-1.5 font-sans text-[12px] text-fg enabled:hover:bg-hover enabled:hover:text-fg disabled:cursor-default disabled:opacity-40"
                  :disabled="closeBusy !== null"
                  @click="teardown"
                >
                  Keep worktree
                </button>
                <button
                  data-testid="ccx-remove"
                  class="cursor-pointer rounded-md border border-border bg-elevated px-3 py-1.5 font-sans text-[12px] text-secondary enabled:hover:border-err-text enabled:hover:bg-[var(--err-hover-bg)] enabled:hover:text-err-text disabled:cursor-default disabled:opacity-40"
                  :disabled="closeChecking || closeBusy !== null"
                  @click="removeAndClose"
                >
                  {{ removeButtonLabel }}
                </button>
                <button
                  data-testid="ccx-cancel"
                  class="cursor-pointer rounded-md border border-border bg-elevated px-3 py-1.5 font-sans text-[12px] text-secondary enabled:hover:bg-hover enabled:hover:text-fg disabled:cursor-default disabled:opacity-40"
                  :disabled="closeBusy !== null"
                  @click="cancelClose"
                >
                  Cancel
                </button>
              </div>
            </template>
            <template v-else>
              <p data-testid="ccx-warn" class="m-0 font-sans text-[12px] text-[var(--warn-text,#e0a030)]">{{ closeError }}</p>
              <div class="flex flex-wrap gap-1.5">
                <button
                  data-testid="ccx-remove"
                  class="cursor-pointer rounded-md border border-border bg-elevated px-3 py-1.5 font-sans text-[12px] text-secondary enabled:hover:border-err-text enabled:hover:bg-[var(--err-hover-bg)] enabled:hover:text-err-text disabled:cursor-default disabled:opacity-40"
                  :disabled="closeBusy !== null"
                  @click="removeAndClose"
                >
                  {{ closeBusy === REMOVE_KEY ? "Removing…" : "Retry" }}
                </button>
                <button
                  data-testid="ccx-close-cell"
                  class="cursor-pointer rounded-md border border-border bg-elevated px-3 py-1.5 font-sans text-[12px] text-secondary enabled:hover:bg-hover enabled:hover:text-fg disabled:cursor-default disabled:opacity-40"
                  :disabled="closeBusy !== null"
                  @click="teardown"
                >
                  Close cell
                </button>
              </div>
            </template>
          </div>
        </div>
      </template>
      <CellLaunchForm
        v-else
        :dir="dirInput"
        :agent="pickedAgent"
        :choice="launchChoice"
        :default-cwd="defaultCwd"
        :presets="presets"
        :config-unavailable="configUnavailable === true"
        :launchers="launchers"
        :custom-agents="customAgents ?? []"
        :accounts="accounts ?? []"
        :account="accountId"
        :open-session-ids="openSessionIds"
        :open-cwds="openCwds"
        @update:dir="onLaunchDir"
        @update:agent="choosePickedAgent"
        @update:choice="(value) => (launchChoice = value)"
        @update:account="(value) => (accountId = value)"
        @start="startPickedAgent"
        @resume="resumeSession"
        @run="(cmd) => emit('run', cmd)"
        @launch="(pick) => emit('launch', pick)"
        @remove-preset="(path) => emit('remove-preset', path)"
        @retry-config="emit('retry-config')"
        @close="emit('close')"
      />
    </div>
  </div>
</template>
