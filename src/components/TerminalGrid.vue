<script setup lang="ts">
import { pressing } from "../composables/pressedControl";
import { takeFilesPanelSeed } from "../composables/filesPanelSeed";
import { ref, computed, onMounted, onBeforeUnmount, onActivated, watch, nextTick, useTemplateRef } from "vue";
import TerminalCell from "./TerminalCell.vue";
import CommandCell from "./CommandCell.vue";
import LauncherCell from "./LauncherCell.vue";
import CockpitRowMenu from "./CockpitRowMenu.vue";
import PeerNameChip from "./PeerNameChip.vue";
import CockpitHeader from "./CockpitHeader.vue";
import * as conn from "../composables/useTerminalConnections";
import { trackStyle, layoutForCount } from "./gridLayout";
import { cockpitLines } from "../composables/cockpitLines";
import { cockpitCompact } from "../composables/cockpitCompact";
import { cockpitIdleOneLine } from "../composables/cockpitIdleOneLine";
import { dragSplitter } from "../composables/dragSplitter";
import { flipKeyframes, flipPairs, onScreen, FLIP_MS, FLIP_EASING } from "./cellFlip";
import { canDropCellBefore, canMoveCell, reorderBefore, type Cell } from "./gridTabs";
import { slotKeyOfUid, uidOfSlotKey } from "./cellSlotKey";
import { dropBeforeUid, dropSlot, pointerInside, type RowBox } from "./rosterDrag";
import { rosterStatusKey, type AttentionStatus } from "./attentionStatus";
import { burnerLabel, burnerOf, burnerOfProgram, effortOfView, type Burner } from "./burner";
import RosterRailMark from "./RosterRailMark.vue";
import RosterStove from "./RosterStove.vue";
import { showsStove, stoveOf, type StoveProject } from "./stove";
import type { ProjectRepo } from "../../common/dirProject";
import { cockpitStove } from "../composables/cockpitStove";
import { hasGoneQuiet } from "./quietSession";
import { QUIET_AFTER_MINUTES } from "../../common/quietFrame";
import { cellPlacement, teleportKey, type CellPlacement } from "./cellTeleport";
import { collectionTerminalClaim } from "../composables/collectionTerminalClaim";
import type { RunCommand } from "./runCommand";
import type { PrPhase, WorkPhase } from "./rosterPhase";
import type { SessionCollection } from "../../common/sessionCollection";
import { sanitizeTerminalLines } from "../../common/terminalLines";
import type { CwdPreset } from "./presets";
import type { Launcher, LaunchPick } from "./launchers";
import type { CustomAgent } from "../../common/customAgents";
import type { AgentAccount } from "../../common/agentAccounts";
import { isCellSelfAction, isPaneAction, paneOfAction, type CellAction } from "../../common/headerActions";
import { requestCanvasApps } from "../composables/canvasAppsRequest";
import { actionAllowedOn, activityKeyOf, onThisMachine, paneAllowed, pathOnHost, sessionChannelOf } from "./remoteCell";
import { isLocalCellOf } from "./localSessionCell";
import { parseRemoteAskQuestion, REMOTE_ASK_QUESTION_CHANNEL, remoteSessionKey } from "../../common/remoteHosts";
import { dirKeyOf } from "../composables/dirAddress";
import { registerGridCellRunner } from "../composables/useGridCellAction";
import { requestCellAction } from "../composables/useCellAction";
import { shouldFlipZoom } from "./cellChromeRules";
import { rosterAlertClass } from "./rosterAlertClasses";
import { attentionAction, type MenuPoint } from "./rowMenu";
import { rowMenuFor, type RowMenuModel } from "./thumbnailRowMenu";
import { useRosterAlert } from "../composables/useRosterAlert";
import { formatCwd } from "./cwdDisplay";
import FilesPane from "./FilesPane.vue";
import ReplyFilesStrip from "./ReplyFilesStrip.vue";
import { replyStripSession } from "./replyStripSession";
import { replyStatus } from "../composables/replyFilesRefresh";
import { useReplyFiles } from "../composables/useReplyFiles";
import { replyFilesMarkCount, seenFromStrip, type StripShown } from "./replyFilesMark";
import HostMark from "./HostMark.vue";
import type { FilesPaneState } from "./filesPaneState";
import GuiPanel from "./GuiPanel.vue";
import CheckCard from "./CheckCard.vue";
import CollectionsPane from "./CollectionsPane.vue";
import ToolsPane from "./ToolsPane.vue";
import PromptsPane from "./PromptsPane.vue";
import TranscriptPane from "./TranscriptPane.vue";
import { rightPaneStyle } from "./rightPaneStyle";
import {
  clampPaneWidth,
  clampSecondary,
  splitterKeySize,
  splitterKeyWidth,
  MIN_GUI,
  MIN_ROSTER,
  MIN_STRIP,
  MIN_TERMINAL,
  MIN_TERMINAL_HEIGHT,
  TERMINAL_STRIP,
} from "./splitterWidth";
import { setFilesPaneOpener, tryOpenInPane } from "../composables/filesPaneOpener";
import { isFileLinkOpensPaneEnabled } from "../composables/fileLinkOpensPane";
import { arrivesOverTerminal } from "../composables/conversationPaneCover";
import type { FileLocation } from "../../common/filePathLocation";
import { paneCanShowClick, paneRootedHere, paneToOpenBeside } from "./paneClickTarget";
import { onToolGroupsAnnounced } from "../composables/useToolGroupsAnnounce";
import { usePubSub } from "../composables/usePubSub";
import { isDrawnResult } from "../utils/drawnResult";
import { hasCanvasGroup, hasCollectionsGroup } from "../../common/toolGroups";
import type { RightPane } from "./gridCell";
import { NO_PANES, withPaneOpened, withPaneRemoved, withShownPaneClosed, readStack, shownPane, type CellPanes, type StackedPane } from "./rightPaneStack";
import QuestionPane from "./QuestionPane.vue";
import { ASK_QUESTION_CHANNEL, isAskQuestionDone, isAskQuestionEvent } from "../../common/askQuestion";
import { PANE_COMMAND_CHANNEL, checkClosedNotice, checkSummary, isPaneCommand, type CheckAnswer, type PaneTarget } from "../../common/paneCommand";
import { createPaneCommandBox } from "../composables/paneCommandBox";
import { fetchOpenCheck, postCheckClosed } from "../composables/openCheck";
import { fetchOpenQuestion, postAnswer, postWords } from "../composables/openQuestion";
import type { AnswerFailure, AskQuestionEvent } from "../../common/askQuestion";
import { createQuestionBox } from "../composables/questionBox";
import { parsePaneStore, rememberPane, recallPane } from "./filesPaneStore";
import { isRecord } from "../../common/isRecord";
import { asTerminalAgent, type SessionAgent } from "../../common/sessionAgent";
import type { AgentReport } from "./gridCell";
import { hasStoredCard, storiesRootsFrom, type StoriesRoots } from "../composables/canvasOpenFile";
import { jsonBody } from "../jsonBody";
import { isUnknownArray } from "../../common/isUnknownArray";
import { fetchWithTimeout } from "../utils/fetchWithTimeout";
import { useI18n } from "vue-i18n";
import { officeMode } from "../composables/officeMode";
import { useInertWhileCovered } from "../composables/useInertWhileCovered";
import { waitsForHost } from "../composables/lateRemoteFocus";
import type { FilesPaneAction, FilesTabAction } from "./filesPaneActions";
import { givesBackEnlargement, keptPaneEnlargement } from "./paneEnlargement";

const { t } = useI18n();

// Renders the grid, auto-sized to the cell count, fully controlled by GridView:
// `cells` is the active page's slice (≤9) when nothing is zoomed, and `expandedUid`
// the zoomed cell; every change is emitted up by uid.
// Expanding a cell switches to a filmstrip — the zoomed cell (teleported to the
// overlay) fills the top, the rest line up in a scrollable strip below. While
// zoomed, GridView passes EVERY cell (all tabs), so the strip shows them all live.
// A cell carrying a `command` renders as a CommandCell (a running script.json
// command) instead of the Claude launcher/terminal.
export interface CockpitRow {
  uid: number;
  cwd: string | null;
  // What the row runs: an agent, "shell" for a launcher or a run-command cell, or null for a cell
  // that has launched nothing yet. Null rather than a default, so the header can decline to mark
  // a row it cannot name — see rosterAgent() in GridView.vue.
  agent: SessionAgent | null;
  status: AttentionStatus;
  inBackground: boolean; // working only because of background tasks the last turn left (#3977)
  memo: string | null; // the user's own one-line note (#1084)
  peerName: string | null; // what the other Claude Code sessions call this one (#3237); null for every other agent
  summary: string | null; // AI title
  prompt: string | null; // current user prompt
  response: string | null; // tail of the agent's latest reply
  fallback: string | null; // label when there's no prompt/summary yet (launcher/command name)
  name: string | null; // the session's name, or null when it has none yet
  title: string; // the one line a compact row keeps (#3270): the session's name, in the cell header's tiers
  phase: PrPhase; // the branch's PR workflow phase (`none` until a PR exists)
  workPhase: WorkPhase | null; // planning vs editing while working; null when unknown / not working
  project: ProjectRepo | null; // what the stove groups the row by (#4387); null while unknown
  collection: SessionCollection | null; // the collection this chat was started from (#2020), or null
  headerColor: string | null; // the directory's configured header background, tinting the row
  headerTextColor: string | null; // and its text colour, so the row stays legible on that tint
  iconUrl: string | null; // the directory's `icon` image (#1421), or null when it sets none
  parked: boolean; // set aside by the user (#992) — the row sinks, unless it is blocked
  parkable: boolean; // a TerminalCell, the one cell type that can be set aside
  markable: boolean; // a TerminalCell holding a session, so it can be marked unread/read (#2299)
}
const props = defineProps<{
  cells: Cell[];
  expandedUid: number | null;
  // A text row per cell for the cockpit list shown beside the expanded terminal.
  listRows: CockpitRow[];
  defaultCwd: string | null;
  /** The workspace subtree the mulmoScript plugin serves stories from (#1933), read from
   *  `/api/config`: the id a card carries, and the CANONICAL path to compare a file against. */
  storiesRoots?: Array<{ id: string; paths: string[] }>;
  presets: CwdPreset[];
  // The saved directories could not be read — handed down so the launch form can say so.
  configUnavailable?: boolean;
  launchers: Launcher[];
  // The user's own ways of starting Claude Code, for the Agent Picker in an empty cell (#1414).
  // Optional, unlike `launchers`: an install with none configured is the normal case, and the
  // picker's built-in options are the whole list then.
  customAgents?: CustomAgent[];
  accounts?: AgentAccount[];
  home: string | null;
  // Manual sort mode: each cell shows move buttons to reorder.
  reorderable?: boolean;
  openSessionIds: string[];
  openCwds: string[];
  // While a cell is zoomed: cockpit roster (true) vs thumbnail strip (false). Owned by GridView
  // so the toggle can live in the global toolbar rather than float over the stage.
  listMode: boolean;
  // The cell last gone to, whose terminal can still be waiting for its host.
  goneTo?: number | null;
}>();

// The slot key of the cell numbered `uid` in this grid, or null when it holds no such cell.
const slotOf = (uid: number): string | null => slotKeyOfUid(props.cells, uid);

const emit = defineEmits<{
  (e: "session" | "cwd", uid: number, value: string): void;
  (e: "close" | "toggle-expand" | "focus-cell" | "new-here", uid: number): void;
  (e: "run" | "runSpare", uid: number, command: RunCommand): void;
  (e: "launch", uid: number, pick: LaunchPick): void;
  (e: "move", uid: number, dir: -1 | 1): void;
  // A cell action only the whole grid can carry out (the launch panel, a new cell, closing, unread).
  (e: "cell-shortcut", uid: number, action: CellAction): void;
  // Manual reorder to an arbitrary slot (a roster row dragged by its header): put `uid` in front of
  // `beforeUid`, or at the end of the list when that is null.
  (e: "move-before", uid: number, beforeUid: number | null): void;
  (e: "status", uid: number, value: AttentionStatus): void;
  (e: "agent", uid: number, value: AgentReport): void;
  (e: "park", uid: number, value: boolean): void;
  // Shared preset list events — uid-less since they mutate the one config list.
  (e: "record-cwd" | "remove-preset", value: string): void;
  // Read the config again, after it could not be read at all — uid-less for the same reason.
  (e: "retry-config"): void;
}>();

const gridStyle = computed(() => trackStyle(layoutForCount(props.cells.length)));

// Whether a roster row that is waiting on the user blinks (#1131). The row's amber stays either
// way; this is only the motion.
const { blink: rosterBlink } = useRosterAlert();

// The keyboard-focused cell, so it can lift + zoom slightly in place. `focusin` bubbles from the
// xterm textarea up to the grid, so one delegated listener suffices. It's sticky: focus moving to
// the toolbar doesn't reset it — only another cell taking focus moves the emphasis.
const focusedUid = ref<number | null>(null);
function onFocusIn(e: FocusEvent) {
  const target = e.target;
  if (!(target instanceof HTMLElement)) return;
  const el = target.closest<HTMLElement>("[data-uid]");
  if (!el?.dataset.uid) return;
  focusedUid.value = Number(el.dataset.uid);
  // GridView needs it too: un-zoomed it is the only "which terminal am I on" there is, and the
  // keyboard shortcuts rotate from it.
  emit("focus-cell", focusedUid.value);
}

// Returning to the grid via a top-tab switch reactivates it under <KeepAlive>, which does
// NOT re-run the cells' attach()/focus() — so nothing restores the cursor. Put it back in
// whichever cell last held it (sticky `focusedUid`, tracked in both the grid and the
// zoomed slot). Grid cells' durable connections are keyed by the cell's id (cellSlotKey.ts).
onActivated(() => {
  const uid = focusedUid.value;
  const key = uid === null ? null : slotOf(uid);
  if (key !== null) void nextTick(() => conn.focus(key));
});
// Per-cell class: `flipping` drives the zoom FLIP, `focused` the in-place lift of the active cell —
// suppressed while expanded or mid-flip so it never fights those animations.
function cellClass(uid: number) {
  return {
    flipping: flippingUids.value.has(uid),
    focused: uid === focusedUid.value && props.expandedUid === null && !flippingUids.value.has(uid),
  };
}
// Hand the flip's timing to the stylesheet so the fade under it can't drift out of sync.
const flipVars = { "--flip-ms": `${FLIP_MS}ms`, "--flip-ease": FLIP_EASING };

// The zoomed cell is teleported up here; the target must exist before it moves, so
// hold off until mounted (covers a reload that restores a zoom).
const zoomMain = ref<HTMLElement | null>(null);
const mounted = ref(false);
onMounted(() => (mounted.value = true));
const zoomed = computed(() => props.expandedUid !== null && mounted.value);
// Roster or thumbnail strip beside the enlarged cell. Office mode is always the roster's layout,
// with the roster itself left out: the strip would put every other terminal under the chat.
// Named as the prop is, so the template and the script read the one answer.
const listMode = computed(() => props.listMode || officeMode.value);

// The file pane beside the enlarged cell, or beside the tiled grid (#3027). ONE pane, not one per
// cell: it re-roots to whichever cell it is on, so walking the zoom doesn't accumulate editors. WHICH pane a cell has open is
// that cell's own (#1378, see paneByCell); the width is per-browser (localStorage), like the
// single view's splitter and the terminal font size.
//
// Keyed by SESSION rather than by uid, which is the number the map below uses: a uid is not the
// same number after a reload, and a session is what a cell still is (#958 does the same for the
// files pane's contents, keyed by directory).
const PANE_OPEN_KEY = "pane_open_by_session";
const PANE_WIDTH_KEY = "files_pane_width";
// What each directory had open, so a reload lands back on the file rather than the tree root (#958).
const PANE_STATE_KEY = "files_pane_state";
const PANE_WIDTH_DEFAULT = 480;
// Storage can throw (private mode / storage-blocked contexts), so both reads are best-effort.
const stored = (key: string): string | null => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};
const remember = (key: string, value: string): void => {
  try {
    localStorage.setItem(key, value);
  } catch {
    // storage blocked: the pane still works this session, it just isn't remembered
  }
};
// Which pane holds the one right-pane slot (see gridCell.ts):
//   files   — the file tree/editor (the original occupant).
//   canvas  — what the agent DREW: the GUI plugin views for this cell's session.
//   tools   — which GUI tools this session actually has, read-only.
//   prompts — what you ASKED this session for, read-only.
//
// The guard comes from gridCell.ts's own list rather than being re-spelled here: this one is what
// a persisted pane is read back through, and a member missing from it is a pane that silently
// never reopens.

// Which cell the pane is on — the identity everything else hangs off. The UID rather than the
// directory: two terminals in the same repository is the ordinary case here, and keying on the
// directory would leave the pane bound to the cell it started on while the zoom moved to its
// neighbour. It TRAILS the enlarged cell rather than mirroring it: with nothing enlarged the row
// is merely hidden (see the template) and the pane keeps the cell it was on, and it also stays
// behind when a re-root could not be saved out of — so a snapshot is filed under the cell the
// pane is on rather than the one it failed to reach.
const paneUid = ref<number | null>(null);
// Where the pane should be while nothing is enlarged (#3027): the cell whose menu last opened it,
// so moving the keyboard across tiles never re-roots a files pane under the user. The re-root
// watcher moves `paneUid` here, and keeps this in step with every move it makes, which is how a
// collapsed zoom leaves the pane on the cell that was enlarged.
const tiledPaneUid = ref<number | null>(null);

// Which panes each cell has open (#1378), stacked (#3213). ABSENT means never asked, which is where
// a cell starts and what lets a reload restore one; an EMPTY stack is a cell whose panes the user
// closed, which has to stay closed. The pane on screen is still ONE, because one cell is enlarged at
// a time — what is per-cell is which panes, and in what order.
const paneByCell = ref(new Map<number, CellPanes>());
// The stacks, by session, so a reload lands each cell back on its own panes rather than on one value
// for the whole grid. Written on every change, read once per cell.
const paneBySession = new Map<string, StackedPane[]>(readPaneBySession(stored(PANE_OPEN_KEY)));
function readPaneBySession(raw: string | null): [string, StackedPane[]][] {
  try {
    const parsed: unknown = raw === null ? null : JSON.parse(raw);
    if (!isRecord(parsed)) return [];
    return Object.entries(parsed)
      .map(([session, value]): [string, StackedPane[]] => [session, readStack(value)])
      .filter(([, stack]) => stack.length > 0);
  } catch {
    return []; // an older or hand-edited value: start closed rather than throw on mount
  }
}

// What the pane is showing. Derived from the cell it is ON rather than from the enlarged one:
// collapsing the zoom only HIDES the row (see the template), so the pane stays mounted with its
// editor and buffer intact — reading the enlarged cell here would close it on every collapse.
const panesOf = (uid: number): CellPanes => paneByCell.value.get(uid) ?? NO_PANES;
const rightPane = computed<RightPane | null>(() => (paneUid.value === null ? null : shownPane(panesOf(paneUid.value))));
const filesOpen = computed(() => rightPane.value === "files");
/** What a given cell has open, for its own header buttons. */
const paneOf = (uid: number): RightPane | null => shownPane(panesOf(uid));

const cellOf = (uid: number | null): Cell | undefined => (uid === null ? undefined : props.cells.find((cell) => cell.uid === uid));
// A cell's session as activity names it: the bare id here, `host/id` for a remote cell (#3506), whose
// id can equal a local one's (#4157). Dialogs and remembered panes are keyed by it; a local key is
// still the bare id, so panes an older version saved read back.
const cellKeyOf = (uid: number | null): string | null => {
  const cell = cellOf(uid);
  return cell ? activityKeyOf(cell) : null;
};
// Whether this cell may do `action` here; for a remote cell, only what is routed to its host (remoteCell.ts).
const allowedOn = (uid: number | null, action: CellAction): boolean => actionAllowedOn(props.cells, uid, action);
// Which side panes a remote cell may open is `paneAllowed`'s list: those read its host through the gateway.
const panesAllowedOn = (uid: number | null, pane: RightPane): boolean => paneAllowed(cellOf(uid)?.remoteHost, pane);

// The cell the re-root watcher puts the pane on: the enlarged one, or with nothing enlarged the one
// asked for from a tile.
const paneTargetUid = computed(() => (zoomed.value ? props.expandedUid : tiledPaneUid.value));
// The cell the pane's CONTENTS answer for — session, directory, agent, where text is typed. The
// enlarged cell while there is one, exactly as before; on the tiled grid the cell the pane is on.
const paneCellUid = computed(() => props.expandedUid ?? paneUid.value);
// The tiled grid is handed one page of cells, so a pane whose cell is on another page has nothing
// beside it to belong to. Hidden then, not closed: its editor stays mounted, as it does on collapse.
const paneOnScreen = computed(() => rightPane.value !== null && (zoomed.value || cellOf(paneUid.value) !== undefined));
const tiledPane = computed(() => !zoomed.value && paneOnScreen.value);
const zoomRowClass = computed(() => {
  if (zoomed.value) return "zoom-row relative flex min-h-0 min-w-0 flex-auto";
  return tiledPane.value ? "order-last flex min-h-0 flex-none" : "hidden";
});

// Sessions kept, newest last. A browser-wide cap for the same reason the files pane's store has
// one: without it this grows for as long as the user starts terminals, and localStorage answers a
// quota error by failing the whole write.
const MAX_REMEMBERED_SESSIONS = 40;

function persistPane(uid: number, stack: StackedPane[]): void {
  const key = cellKeyOf(uid);
  if (!key) return; // a launcher or a cell still starting: nothing stable to file it under
  paneBySession.delete(key); // re-inserted so the cap drops the least recently used
  if (stack.length > 0) paneBySession.set(key, stack);
  const kept = [...paneBySession.entries()].slice(-MAX_REMEMBERED_SESSIONS);
  remember(PANE_OPEN_KEY, JSON.stringify(Object.fromEntries(kept)));
}

// A cell shown for the first time takes the pane its SESSION had before the reload. Only when the
// cell has no answer of its own: panes the user closed are an answer, which is why the map holds
// an empty stack rather than dropping the entry.
function restoreSessionPane(uid: number): void {
  if (paneByCell.value.has(uid)) return;
  const key = cellKeyOf(uid);
  const stack = key === null ? undefined : paneBySession.get(key);
  if (stack) paneByCell.value = new Map(paneByCell.value).set(uid, { stack, question: false });
}
// A pane taken full-width: it covers the enlarged terminal, NOT the roster — a document the agent
// drew is read, and 480px of a split row is not a reading width. Canvas and Tools can ask for it;
// the files pane is edited beside the terminal and does not.
//
// Deliberately NOT remembered, unlike the pane's width and open-state (and unlike the first cut of
// this, which was): a pane that opens on top of the terminal is a surprise every time but the one
// where you asked for it, and the thing it hid is the thing you were working in. So it lasts as
// long as the pane does — closing it, or switching to another one, is the end of the takeover.
const paneExpanded = ref(false);
// Collections joins canvas/tools in the full-width mode: it is a browser, not a sidebar strip.
// Never on the tiled grid: there the pane sits beside every tile, and covering them is not a view of
// the grid any more.
const paneFull = computed(() => zoomed.value && paneExpanded.value && rightPane.value !== null && rightPane.value !== "files");
function togglePaneExpanded(): void {
  paneExpanded.value = !paneExpanded.value;
}
// Collapsing the zoom is the other way out of the takeover, and it does not go through
// setRightPane: the pane stays mounted, merely hidden with the row. Without this, zooming back in
// — on ANY cell — would come up full-width. Reported by CodeRabbit on PR #1333.
watch(zoomed, (is) => {
  if (!is) paneExpanded.value = false;
});
const paneWidth = ref(Number(stored(PANE_WIDTH_KEY)) || PANE_WIDTH_DEFAULT);
const zoomRow = ref<HTMLElement | null>(null);
// A separator is `flex-none` and belongs to NEITHER side, so counting its 5px as usable is how a
// terminal ends up just under its floor. Subtracted from every space a splitter divides.
const SEPARATOR_PX = 5;
// The pane keeps its 1px left border even with its content squeezed to nothing, so that pixel
// exists for as long as the pane is open and is not the terminal's to spend either.
const PANE_CHROME_PX = SEPARATOR_PX + 1;

// Between the keystrokes that answer a question dialog. The dialog rebuilds itself between
// questions and after a toggle, so the keys are paced rather than written as one block.
// On the tiled grid the row holds the pane alone, and what the pane divides is the stage it shares
// with the tiles.
const rowWidth = () => Math.max(0, ((zoomed.value ? zoomRow.value : stage.value)?.clientWidth ?? 0) - (rightPane.value ? PANE_CHROME_PX : 0));
// Mirrored into a ref so the separator can announce its range (a plain function call would not
// re-render when the row resizes). The pane's floor gives way to the terminal's on a narrow row,
// which is why the minimum is itself clamped.
const rowWidthNow = ref(0);
const paneMax = computed(() => Math.max(0, rowWidthNow.value - MIN_TERMINAL));
const paneMin = computed(() => Math.min(MIN_GUI, paneMax.value));

// The terminal-click entrance (the close button is below). It acts on the pane that is on screen,
// which is `paneUid` — normally the enlarged cell, but not while the pane trails a re-root it could
// not save out of.
function showFilesPane(): void {
  setRightPane("files", paneUid.value ?? props.expandedUid);
}
// The pane's own close button. It awaits the save, and meanwhile a pane pressed or a zoom move can
// take the slot and unmount the files pane, or swap what is on top, so the pane's own `close`
// would land late or not at all. The close is decided here instead, against where Files is NOW:
// on top of that cell's stack, it closes as usual; under another pane, it is taken out from there.
// A Files opened again on that cell while the save was pending is a newer request, and stays.
const filesOpenedTimes = new Map<number, number>();
async function closeFilesOnceSaved(saved: Promise<boolean>): Promise<void> {
  const uid = paneUid.value ?? props.expandedUid;
  if (uid === null) return;
  const openedBefore = filesOpenedTimes.get(uid);
  if (!(await saved) || filesOpenedTimes.get(uid) !== openedBefore) return;
  if (paneOf(uid) === "files") {
    setRightPane(null, uid);
    return;
  }
  const next = withPaneRemoved(panesOf(uid), "files");
  paneByCell.value = new Map(paneByCell.value).set(uid, next);
  persistPane(uid, next.stack);
}

// Switching panes is the same event as closing the files one, because the files pane unmounts
// either way — so its buffer has to be saved on both paths, not just on close.
//
// `pane` is opened, or moved to the top if that cell has it already; `null` closes the one on screen,
// which shows the pane it covered (#3213).
//
// `uid` is which cell is being answered. It defaults to the enlarged one, and is passed
// explicitly by the path that has just ASKED for an enlargement: the parent owns `expandedUid`,
// so it is still the previous cell when openCanvasFor reaches here.
// Whether answering `uid` changes what is on screen. The enlarged cell does even while the pane trails
// another one after a re-root it could not save out of: setRightPane moves the pane to it.
const changesScreen = (uid: number): boolean => paneUid.value === null || paneUid.value === uid || uid === props.expandedUid;
const hostOf = (uid: number | null): string | null => cellOf(uid)?.remoteHost ?? null;
// A files pane on screen without a root shows the server's default folder: it has a tree and perhaps
// a buffer, so it is moved like one with a root.
const paneHasTree = (): boolean => paneCwd.value !== null || (filesOpen.value && filesPane.value !== null);
// The files pane is still rooted on another cell, or on this cell's old directory or host: a move a
// failed save refused, or one still saving. Asking for Files here again retries it rather than
// relabelling the pane.
const paneTrails = (uid: number): boolean => paneHasTree() && (paneUid.value !== uid || paneCwd.value !== cwdOf(uid) || paneHost.value !== hostOf(uid));
// Files asked for on the cell the pane should be on, while it trails: the re-root watch makes that
// move and saves on the way, so a caller that saved first would race it with a second write.
const watchMovesFilesTo = (uid: number): boolean => filesOpen.value && uid === paneTargetUid.value && paneTrails(uid);

function setRightPane(pane: RightPane | null, uid: number | null): void {
  if (uid === null) return; // no cell to answer for: nothing is enlarged and the pane is on none
  const next = pane === null ? withShownPaneClosed(panesOf(uid)) : withPaneOpened(panesOf(uid), pane);
  const shown = shownPane(next);
  if (pane === "files") filesOpenedTimes.set(uid, (filesOpenedTimes.get(uid) ?? 0) + 1);
  const leavingFiles = filesOpen.value && changesScreen(uid) && shown !== "files";
  if (leavingFiles) rememberPaneState(paneUid.value);
  // The pane moves to this cell only if it is the one on screen. A button pressed on a TILED cell
  // records what that cell wants and nothing more: moving the pane there would unmount an editor
  // that is merely hidden behind the grid, with a buffer nobody asked to close. The zoom watcher
  // moves it — and flushes — when that cell is actually enlarged.
  const retriesMove = shown === "files" && watchMovesFilesTo(uid);
  if (!retriesMove && (uid === props.expandedUid || paneUid.value === null)) paneUid.value = uid;
  paneByCell.value = new Map(paneByCell.value).set(uid, next);
  if (retriesMove) retryRefusedMove();
  persistPane(uid, next.stack);
  // Every arrival at a pane is a split row. See paneExpanded: the takeover is asked for, never
  // inherited — including by the same pane reopened later. The conversation is the one pane whose
  // takeover can be asked for ahead of time, in the config (#4244).
  //
  // Only when this is the pane on screen: a button pressed on a tiled cell has not changed what
  // the user is looking at, and collapsing THAT pane out of full width would be a second cell's
  // button rearranging the one in front of them.
  if (paneUid.value === uid) paneExpanded.value = arrivesOverTerminal(shown);
  // Leaving files drops the directory it was on, so coming back re-roots to whichever cell the pane
  // is on THEN rather than resuming a directory the user has since walked away from.
  if (leavingFiles) [paneCwd.value, paneHost.value] = [null, null];
  if (pane === null) giveBackEnlargement();
}

// The unread-canvas chip on a tiled cell: enlarge that cell AND put the pane beside it, in one
// click. Two steps because the pane only exists while a cell is enlarged — asking the user to
// expand first and then find the button is the gesture this chip exists to remove.
//
// Also exposed (below) for a chat placed with a collection already seeded into its Canvas: same
// two steps, same reason, just nobody clicking. It stays ONE function because "reveal this cell's
// canvas" has to mean the same thing however it is reached — including the files-buffer flush,
// which a second implementation would be the natural place to forget.
//
// `enlarge` is the one thing the callers disagree about, and it matters only because the flush
// above is ASYNC. A click on the chip means "bring that cell here", so a zoom that moved while the
// buffer was being saved must still end on the cell that was asked for. The agent drawing on the
// cell you are looking at means "put it beside what is already there" — if the user has walked the
// zoom away in the meantime, enlarging the drawing cell back would be exactly the takeover that
// case refuses to do, so it gives up instead. Caught by Codex on PR #1227.
//
// `stillWanted` is the same worry as `enlarge` for a caller that DOES enlarge but was not asked
// for by a click. The flush is a network save, and the files pane stays mounted while the grid is
// tiled (the zoom row is hidden, not unmounted), so an automatic reveal can be several hundred ms
// away from its own preconditions by the time it lands — the user may have zoomed a cell by hand or
// walked off to an overlay in between, and taking the screen back then is precisely the takeover
// this path exists to avoid. Re-asked AFTER the await, so it sees the world the enlargement would
// actually happen in. A click passes nothing: "bring that cell here" survives whatever moved.
// Raised by Codex on this PR, the same race it caught in #1227.
//
// The enlargement is the ordinary `toggle-expand`, and it is only ever an ENLARGEMENT: the guard
// below means the cell asked for is never the one already enlarged, so the toggle cannot collapse
// the zoom out from under a drawing. It reaches a single-terminal grid too — that used to be
// refused (#374), which made the pane unreachable there; see toggleExpand in gridTabs.ts.
// Each pane request below awaits the files pane's save before it commits, and a later one can
// finish first; only the latest may commit. A question is not one: it must not cancel a press.
let latestPaneRequest = 0;
function startPaneRequest(): () => boolean {
  const request = ++latestPaneRequest;
  return () => request === latestPaneRequest;
}

// The cell enlarged from the tiled grid only so a pane could show; closing what it showed puts the
// grid back (paneEnlargement.ts). Not reactive: nothing renders from it.
let enlargedForPane: number | null = null;
function enlargeFromRow(event: Event, uid: number): void {
  if (uid !== props.expandedUid) pressing(event, () => emit("toggle-expand", uid));
}
function enlargeForPane(uid: number): void {
  enlargedForPane = uid;
  emit("toggle-expand", uid);
  // The parent may not apply it (off the terminals route): a mark on a cell that never enlarged would
  // later take back an enlargement the user made by hand.
  void nextTick(() => (enlargedForPane = keptPaneEnlargement(enlargedForPane, props.expandedUid)));
}
watch(
  () => props.expandedUid,
  (uid) => (enlargedForPane = keptPaneEnlargement(enlargedForPane, uid)),
);
function giveBackEnlargement(): void {
  const expandedUid = props.expandedUid;
  const paneShown = expandedUid !== null && paneOf(expandedUid) !== null;
  if (!givesBackEnlargement({ enlargedForPane, expandedUid, paneShown, checkShown: expandedCheck.value !== null })) return;
  enlargedForPane = null;
  if (expandedUid !== null) emit("toggle-expand", expandedUid);
}

// The Canvas with its Apps list open (#3741): the Canvas first, then the list, which the Canvas takes
// whether it was already showing or was mounted by this. Asked only when THIS request opened the
// Canvas on THIS cell: one superseded while the files pane flushed would otherwise raise the request
// for whichever Canvas the newer one showed. The enlargement is the parent's to apply, so the pane
// reaches the cell a tick later.
async function openAppsFor(uid: number): Promise<void> {
  if (!(await openCanvasFor(uid))) return;
  await nextTick();
  if (rightPane.value === "canvas" && paneUid.value === uid) requestCanvasApps();
}

/** The Canvas of the cell the files pane is beside, after the pane put a card on it. */
function openPaneCellCanvas(): void {
  if (paneCellUid.value !== null) void openCanvasFor(paneCellUid.value);
}

/** True when this request put the Canvas on `uid`; false when it was refused or superseded. */
async function openCanvasFor(uid: number, enlarge = true, stillWanted?: () => boolean): Promise<boolean> {
  if (!panesAllowedOn(uid, "canvas")) return false;
  const isLatest = startPaneRequest();
  if (filesOpen.value && (await filesPane.value?.flush()) === false) return false;
  if (!isLatest() || (stillWanted && !stillWanted())) return false;
  if (props.expandedUid !== uid) {
    if (!enlarge) return false;
    if (props.expandedUid === null) enlargeForPane(uid);
    else emit("toggle-expand", uid);
  }
  // Asked even after an enlargement: the watch that takes `canvasHasCard` re-runs only when the
  // pane's cell CHANGES, and a files pane already beside this tile makes it the same cell before
  // and after — so a card the pane just seeded was never seen, and the Canvas said "not enabled".
  // `setRightPane` below names `uid`, so a zoom that walks while this is asked records the Canvas
  // for the cell asked about, never for the one the user walked to.
  if (mayHaveGainedACard()) await adoptStoredCard();
  if (!isLatest()) return false;
  // Named rather than left to default: the enlargement above is the PARENT's to apply, so
  // `expandedUid` is still the previous cell when this runs.
  setRightPane("canvas", uid);
  return true;
}

// `canvasHasCard` is a CACHE, taken when the enlargement last changed. Seeding a card for the cell
// that is ALREADY enlarged leaves it stale, and the pane then says "not enabled for this session"
// over a card sitting in the store — #1965, which reached the deck menu because only the files
// pane's route remembered to set the flag by hand.
//
// Asked here instead, so a route that seeds and then opens cannot forget to. The store is the
// authority anyway: the seed's POST awaits the write before answering, so the GET below sees the
// card — and it answers 200 for a card it DROPPED as well, which a hand-set flag would report as
// something to render.
// Whether a late answer still speaks for the pane's cell: a session is named by its host and its id,
// and a local and a remote session can carry the same id.
const isPaneSession = (sessionId: string, host: string | null): boolean => sessionId === paneCellSessionOnHost.value && host === paneCellHost.value;

const mayHaveGainedACard = (): boolean => paneCellSessionOnHost.value !== null && !canvasAvailable.value && !canvasHasCard.value;

async function adoptStoredCard(): Promise<void> {
  const sessionId = paneCellSessionOnHost.value;
  const host = paneCellHost.value;
  if (!sessionId) return;
  const has = await hasStoredCard(sessionId, host);
  // The zoom can walk while the ask is in flight; `canvasHasCard` is one flag for whichever cell
  // is enlarged, so a late answer must not speak for the cell that replaced it.
  if (isPaneSession(sessionId, host)) canvasHasCard.value = has;
}

// The same gesture for the files pane: the path menu's "Browse files in the app", which is on
// every cell whether it is enlarged or not (#1910). It used to open the full-screen view — the
// pane is what the user is after. With a cell enlarged it moves the zoom to this one; on the tiled
// grid it puts the pane beside the tiles, on this cell, and enlarges nothing (#3027).
//
// Not a toggle. "Browse files" is "show me", the way `openCanvasFor` is; the pane's own close
// button is what puts it away.
//
// The flush condition is narrower than openCanvasFor's only for `files`, which re-roots a files pane
// on ANOTHER cell and leaves one on this cell alone. Any other pane replaces it outright — on this
// cell too, since a collapsed zoom leaves the files pane mounted, hidden, on the cell it was on.
// `stillWanted` is asked again after the save, which awaits: a caller that did not come from a click
// (an agent's showInPane) must not take the zoom back from a cell the user moved to meanwhile.
async function openPaneFor(uid: number, pane: RightPane, stillWanted: () => boolean = () => true): Promise<boolean> {
  if (!panesAllowedOn(uid, pane)) return false;
  const isLatest = startPaneRequest();
  const filesUnmounts = filesOpen.value && (paneUid.value !== uid || pane !== "files") && !(pane === "files" && watchMovesFilesTo(uid));
  if (filesUnmounts && (await filesPane.value?.flush()) === false) return false;
  if (!isLatest() || !stillWanted()) return false;
  if (props.expandedUid === null) tiledPaneUid.value = uid;
  else if (props.expandedUid !== uid) {
    // The pane is decided before the zoom gets there, so its takeover waits for the move to apply —
    // that flush and no later one, or a refused move would hand it to an unrelated zoom.
    conversationAskedOnArrival = arrivesOverTerminal(pane) ? uid : null;
    emit("toggle-expand", uid);
    void nextTick(() => (conversationAskedOnArrival = null));
  }
  setRightPane(pane, uid);
  return true;
}

// A pane asked for by name — a header button, a shortcut, the palette. On the cell the pane is on
// (the enlarged one, or on the tiled grid the one that last opened it) it is the History / Tools
// menu's toggle; on any other cell it is the gesture above, because a toggle there would only record
// what that cell should show later, and an action that visibly does nothing reads as broken.
function pressPane(uid: number, pane: RightPane): void {
  if (!panesAllowedOn(uid, pane)) return;
  if (uid === paneTargetUid.value) void toggleRightPane(pane, uid);
  else if (pane === "canvas" && props.expandedUid !== null) void openCanvasFor(uid);
  else void openPaneFor(uid, pane);
}

// Where every cell action is decided for a NAMED cell: a header button reaches it through
// useGridCellAction, a shortcut or palette pick through GridView. Panes are this component's, what
// the cell does by itself is the cell's, and what needs the whole grid (the launch panel, a new
// cell, closing, unread) goes to GridView's `runCellShortcut`, the path the keyboard already takes.
// False when the cell cannot do it now, so a button can say so.
function runCellAction(action: CellAction, uid: number): boolean {
  if (!allowedOn(uid, action)) return false;
  if (isPaneAction(action)) pressPane(uid, paneOfAction(action));
  else if (action === "apps-open") void openAppsFor(uid);
  else if (isCellSelfAction(action)) return requestCellAction(slotOf(uid), action);
  else if (action === "zoom-toggle") emit("toggle-expand", uid);
  else if (action === "terminal-move-prev" || action === "terminal-move-next") return moveCell(uid, action === "terminal-move-prev" ? -1 : 1);
  else emit("cell-shortcut", uid, action);
  return true;
}

function moveCell(uid: number, dir: -1 | 1): boolean {
  if (!props.reorderable) return false; // only manual order moves a cell; any other would re-sort it
  emit("move", uid, dir);
  return true;
}

onBeforeUnmount(
  registerGridCellRunner((slotKey, action) => {
    const uid = uidOfSlotKey(props.cells, slotKey);
    return uid !== null && runCellAction(action, uid);
  }),
);

// GridView drives this one from OUTSIDE a user gesture (placing a spawned chat whose Canvas is
// already seeded). The pane is TerminalGrid's own state — GridView owns the cells, not what sits
// beside them — so this is the seam rather than another prop to watch.
/** The `files-find` shortcut's entrance (#2099): make sure the files pane is up, then put the
 *  finder over it. Shaped like `showClickedPath` — the other way something outside this component
 *  opens this pane — and for its reason: `showFilesPane` answers for the pane that is ON SCREEN,
 *  which is not always the enlarged cell. The pane can TRAIL another cell after a re-root it could
 *  not save out of, and moving it from here would take that unsaved buffer with it. */
async function openFilesFinder(query = ""): Promise<void> {
  if (!filesOpen.value) showFilesPane();
  await nextTick(); // the pane may have just mounted; `filesPane` is only a ref afterwards
  filesPane.value?.openFinder(query);
}

/** The `files-search` shortcut's entrance (#2140), the same shape as the finder's above and for
 *  every one of its reasons — the pane may not be up, and it may be rooted on another cell. */
async function openFilesSearch(query = ""): Promise<void> {
  if (!filesOpen.value) showFilesPane();
  await nextTick();
  filesPane.value?.openSearch(query);
}

/** The Files pane's tab keys (#2267). Unlike the two above they do NOT open the pane: closing or
 *  switching a tab in a pane that was not up has nothing to act on. `filesPane` is only a ref while
 *  the pane is mounted, so a closed pane answers them with nothing. */
async function filesTab(action: FilesTabAction): Promise<void> {
  if (action === "files-tab-close") await filesPane.value?.closeFrontTab();
  else await filesPane.value?.stepTab(action === "files-tab-next" ? 1 : -1);
}

/** Every Files-pane action the grid's keys and the palette reach, through one entrance. */
async function runFilesAction(action: FilesPaneAction): Promise<void> {
  // The palette's text is taken HERE, before the first await, so the palette can drop what this
  // did not take the moment its call returns: a refused action must not leave text for later.
  if (action === "files-find") return openFilesFinder(takeFilesPanelSeed(action));
  if (action === "files-search") return openFilesSearch(takeFilesPanelSeed(action));
  // Like the tab keys, it needs the pane up and does not open it: there is no selection in a pane
  // that was not there.
  if (action === "files-insert-selection") return void filesPane.value?.insertSelection();
  return filesTab(action);
}

// A session cell closes through its own close(), which asks keep/remove for a worktree. The roster's
// ⋮ and the keyboard used to drop the cell directly, so a worktree was kept without being asked.
const cellClosers = new Map<number, () => unknown>();
const hasClose = (value: unknown): value is { close: () => unknown } => isRecord(value) && typeof value.close === "function";
function rememberCloser(uid: number, instance: unknown): void {
  if (hasClose(instance)) cellClosers.set(uid, instance.close);
  else cellClosers.delete(uid);
}
/** Close a cell the way its own close button would; false when it has no close of its own. */
function requestClose(uid: number): boolean {
  const closer = cellClosers.get(uid);
  if (!closer) return false;
  void closer();
  return true;
}
function closeRow(uid: number): void {
  if (!requestClose(uid)) emit("close", uid);
}

defineExpose({ openCanvasFor, enlargeForPane, openFilesFinder, runFilesAction, runCellAction, filesOpen: () => filesOpen.value, requestClose });

// A pane button: opens its pane on that cell, or closes it when it is already the one that cell
// has. `uid` is the cell whose button was pressed.
async function toggleRightPane(pane: RightPane, uid: number | null = props.expandedUid): Promise<void> {
  if (uid === null) return;
  // Leaving files unmounts the buffer with the pane, so a buffer that could be neither saved
  // nor backed up keeps it open — the error is visible in it. Checked whichever pane was asked
  // for: files unmounts when another pane takes the slot exactly as it does when closed.
  //
  // Only for a cell whose answer reaches the screen: a button pressed on a tiled cell changes that
  // cell's answer and unmounts nothing, so there is no buffer in play.
  const isLatest = startPaneRequest();
  const watchSaves = pane === "files" && paneOf(uid) !== pane && watchMovesFilesTo(uid);
  if (filesOpen.value && changesScreen(uid) && !watchSaves && (await filesPane.value?.flush()) === false) return;
  if (isLatest()) setRightPane(paneOf(uid) === pane ? null : pane, uid);
}

// A cell's project dir — what the pane browses. A cell that hasn't reported one yet (a launcher, a
// session still starting) falls back to the grid's default.
const cwdOf = (uid: number | null): string | null => cellOf(uid)?.cwd ?? props.defaultCwd;
const paneCellCwd = computed(() => cwdOf(paneCellUid.value));

// The pair every "can the Canvas show this file" question is decided against. Both halves come
// from the server: the id because a card carries it, and the path because it is CANONICAL — the
// browser compares lexically and BOTH spellings of the workspace reach the file tree. Absent
// (config not in yet) reads as "no story anywhere", which is what every caller did before the
// named root existed.
const storiesRoots = computed<StoriesRoots>(() => storiesRootsFrom(props.storiesRoots ?? []));

// The session of the cell the pane answers for, for readers that ask THIS server only. Null for a cell
// with no session yet (a launcher, a command cell), and for a remote cell, whose session is on another
// machine. The panes that read a remote cell's host take `paneCellSessionOnHost` instead.
const localSessionOf = (uid: number | null): string | null => {
  const cell = cellOf(uid);
  return onThisMachine(cell?.remoteHost, cell?.session ?? null);
};
const paneCellSessionId = computed(() => localSessionOf(paneCellUid.value));
// The prompts, the conversation, the tool calls and the cards are read where the session runs, a
// remote cell's on its host (#3506).
const paneCellSessionOnHost = computed(() => cellOf(paneCellUid.value)?.session ?? null);
const paneCellHost = computed(() => cellOf(paneCellUid.value)?.remoteHost ?? null);
// The ENLARGED cell's session, which is not the same thing on the tiled grid: what opens the pane by
// itself — a drawing, a question, an agent's showInPane — answers to this one only, so a cell whose
// pane was closed long ago does not put one beside the tiles unasked.
const expandedSessionId = computed(() => localSessionOf(props.expandedUid));

// Which log the Prompts pane reads: claude keeps what a person typed in its own history file,
// codex only in its rollout, and the server needs to be told which (#1748). Absent means Claude —
// the same default `Cell.agent` encodes by omission.
const paneCellAgent = computed(() => asTerminalAgent(cellOf(paneCellUid.value)?.agent));
// What the strip of the last reply's files refreshes on: the pane cell leaving "working" (#4033).
const paneCellStatus = computed(() => replyStatus(props.listRows.find((row) => row.uid === paneCellUid.value)));
const replyStripSessionId = computed(() =>
  replyStripSession({
    paneCellUid: paneCellUid.value,
    paneUid: paneUid.value,
    paneCwd: paneCwd.value,
    paneHost: paneHost.value,
    paneCellCwd: paneCellCwd.value,
    paneCellSessionId: paneCellSessionId.value,
  }),
);
// The enlarged cell's own last-reply files, read whether or not the Files pane is up, so its header
// can say there is something to look at (#4065). A launcher or command cell has no agent reply.
const expandedReplySource = computed(() => {
  const expanded = cellOf(props.expandedUid);
  if (!expandedSessionId.value || !expanded || expanded.launcher || expanded.command) return null;
  return { sessionId: expandedSessionId.value, agent: asTerminalAgent(expanded.agent) };
});
const { files: expandedReplyFiles } = useReplyFiles(
  () => expandedReplySource.value,
  () => replyStatus(props.listRows.find((row) => row.uid === props.expandedUid)),
);
// Per session, the set the strip last put on screen for it.
const replyFilesSeen = ref(new Map<string, string>());
const stripShown = ref<StripShown | null>(null);
const onStripShown = (session: string | null, files: string[]): void => {
  stripShown.value = session === null ? null : { session, files };
};
const expandedReplyMark = computed(() => {
  const session = expandedReplySource.value?.sessionId;
  return session ? replyFilesMarkCount(expandedReplyFiles.value, replyFilesSeen.value.get(session)) : 0;
});
// A strip entry opens as a printed path clicked in that cell would; an absolute path under the cell
// is handed over relative to it, one outside through the one-file grant (#4037).
const openReplyFile = (absPath: string): void => {
  const cwd = paneCellCwd.value;
  if (cwd !== null && replyStripSessionId.value !== null) tryOpenInPane(absPath, cwd, undefined, false, replyStripSessionId.value);
};

// A drawing that lands on the cell you are already looking at opens the Canvas by itself. The
// agent calling presentDocument IS its answer to what was asked; with the pane closed that answer
// left no trace but a count on a chip, which reads as a notification rather than as the reply, and
// the user had to know that a pane exists and which button opens it.
//
// Scoped to the ENLARGED cell. A background cell drawing while ANOTHER is enlarged must not seize
// the screen away from what is being done in that one — that case keeps TerminalCell's unseen-canvas
// chip, which enlarges and opens on click. The case where NOTHING is enlarged is not that: there is
// no work being taken away, so the grid enlarges the drawing cell by itself. That lives in GridView,
// which is the only side that knows every cell (un-zoomed, this component is handed one page).
//
// It re-opens every time, including after the user closed the pane by hand: closing is how you
// dismiss the drawing in front of you, not a standing preference against the next one.
const { subscribe: subscribeSession, onReconnect: onPubSubReconnect } = usePubSub();
let unsubscribeDrawn: (() => void) | undefined;
// A remote cell's drawings arrive from its host through the relay (#3506).
const expandedDrawChannel = computed(() => {
  const cell = cellOf(props.expandedUid);
  return cell?.session ? sessionChannelOf(cell.remoteHost, cell.session) : null;
});

watch(
  expandedDrawChannel,
  (channel) => {
    unsubscribeDrawn?.();
    unsubscribeDrawn = undefined;
    if (!channel) return;
    unsubscribeDrawn = subscribeSession(channel, (data) => {
      if (rightPane.value === "canvas" || props.expandedUid === null) return;
      if (!isDrawnResult(data)) return;
      // Through openCanvasFor rather than setRightPane: the files pane has a buffer to flush on
      // the way out and may refuse to go, and "reveal this cell's canvas" stays one function
      // however it is reached. Never enlarging (see there): a zoom the user moved while that
      // flush was running is theirs to keep.
      void openCanvasFor(props.expandedUid, false);
    });
  },
  { immediate: true },
);
onBeforeUnmount(() => unsubscribeDrawn?.());

// The live AskUserQuestion dialogs, by session (#1679). Held for EVERY session rather than the
// enlarged one alone: the question arrives whenever the agent asks, and a user who enlarges that
// cell a minute later should still find its buttons. Nothing arrives at all while the switch is
// off — the server does not publish (see routes/app-routes.ts). The bookkeeping — including which
// dialogs have closed, which is what stops a late hydration from resurrecting one — is in
// composables/questionBox.ts; what stays here is the PANE, which is the grid's own business.
const questionBox = createQuestionBox(fetchOpenQuestion);
// Why the last answer did not send, and to which dialog: it can come back after the next question, or
// another cell, took the screen. Dropped whenever a question arrives or the zoom moves.
const answerFailure = ref<{ event: AskQuestionEvent; reason: AnswerFailure } | null>(null);
const isHeldQuestion = (event: AskQuestionEvent): boolean => questionBox.get(event.sessionId)?.toolUseId === event.toolUseId;

// A remote cell's dialog is its host's: published, read and answered there.
const paneQuestionKey = computed(() => cellKeyOf(paneCellUid.value));
const expandedQuestionKey = computed(() => cellKeyOf(props.expandedUid));
const expandedQuestion = computed(() => (paneQuestionKey.value ? (questionBox.questions.value.get(paneQuestionKey.value) ?? null) : null));
const failureShown = computed(() => {
  const failed = answerFailure.value;
  const shown = expandedQuestion.value;
  const isShown = shown?.sessionId === failed?.event.sessionId && shown?.toolUseId === failed?.event.toolUseId;
  return failed && isShown ? failed.reason : null;
});

// Answered — in the terminal, in the pane, or cancelled with Esc. The pane goes with the question
// it was opened for: it exists to answer one, and leaving an empty panel behind is something the
// user then has to close by hand.
const dropQuestion = (sessionId: string): void => {
  questionBox.drop(sessionId);
  if (sessionId === paneQuestionKey.value && rightPane.value === "question") setRightPane(null, paneUid.value);
};

function onQuestionMessage(data: unknown): void {
  if (isAskQuestionEvent(data)) {
    questionBox.offer(data);
    answerFailure.value = null;
    // Opened for the user, not merely made available: a question nobody sees is a session that
    // sits blocked. Only for the cell already on screen — enlarging some other cell to reveal a
    // pane would take the user off whatever they were reading.
    if (data.sessionId === expandedQuestionKey.value) void showQuestionPane(data.sessionId);
    return;
  }
  if (isAskQuestionDone(data) && questionBox.close(data)) dropQuestion(data.sessionId);
}
const unsubscribeQuestion = subscribeSession(ASK_QUESTION_CHANNEL, onQuestionMessage);
// A remote host's dialog, re-keyed by its host so it can only be its own cell's.
const unsubscribeRemoteQuestion = subscribeSession(REMOTE_ASK_QUESTION_CHANNEL, (data) => {
  const relayed = parseRemoteAskQuestion(data);
  if (relayed) onQuestionMessage({ ...relayed.question, sessionId: remoteSessionKey(relayed.host, relayed.question.sessionId) });
});
onBeforeUnmount(() => {
  unsubscribeQuestion();
  unsubscribeRemoteQuestion();
});

// The question a session is blocked on, for a browser that was not listening when it arrived — a
// reload or a socket reconnect between the question and its answer. The channel replays nothing,
// and nothing but an arriving question opens this pane, so without this ask the dialog cannot be
// answered from the browser at all. Not revealed if the zoom moved while the ask was in flight.
async function revealQuestion(sessionId: string): Promise<void> {
  await questionBox.hydrate(sessionId);
  // Not re-opened if the user closed this very dialog: they are telling us they will answer in the
  // terminal. The next question in this cell opens as usual (questionBox tracks it per dialog).
  if (!questionBox.has(sessionId) || questionBox.isDismissed(sessionId)) return;
  if (expandedQuestionKey.value === sessionId) await showQuestionPane(sessionId);
}

// The question covers Files like any pane opened over it, and the editor unmounts beneath it, so the
// buffer is saved first. One that can be neither saved nor backed up keeps Files on screen with its
// error, as every other way off Files does; the terminal still takes the answer.
async function showQuestionPane(sessionId: string): Promise<void> {
  const uid = props.expandedUid;
  if (uid === null) return;
  const filesUid = filesOpen.value && changesScreen(uid) ? paneUid.value : null;
  if (filesUid !== null && (await filesPane.value?.flush()) === false) return;
  // The save awaits. A pane opened meanwhile takes the question's place, as it would over the
  // question; the zoom may have moved, or the question been answered.
  if (filesUid !== null && (!filesOpen.value || paneUid.value !== filesUid)) return;
  if (expandedQuestionKey.value === sessionId && questionBox.has(sessionId)) setRightPane("question", uid);
}

// A question that arrived while its cell was tiled — or on another page of the grid — still has a
// session blocked on it, so enlarging that cell is when to show it. Nothing else opens this pane:
// it has no header button, because a control for the rare case would sit in every cell's chrome
// forever, and the moment the question lands is the only other time it opens itself.
watch(
  expandedQuestionKey,
  async (sessionId) => {
    answerFailure.value = null;
    if (sessionId) await revealQuestion(sessionId);
  },
  { immediate: true },
);

// A reconnect is the other way to have missed one: pub/sub replays room membership, not the events
// that landed while the socket was down.
const unsubscribeQuestionReconnect = onPubSubReconnect(() => {
  if (paneQuestionKey.value) void revealQuestion(paneQuestionKey.value);
});
onBeforeUnmount(() => unsubscribeQuestionReconnect());

// Closed by hand, rather than because the question went away: remember WHICH dialog, so returning
// to this cell does not put it back. Answering in the terminal is always available, and a question
// that arrives after this opens normally.
function dismissQuestionPane(): void {
  if (paneQuestionKey.value) questionBox.dismiss(paneQuestionKey.value);
  setRightPane(null, paneUid.value);
}

// What an agent asked of its own cell's right pane (#3022): a file to show, or a checklist. Acted on
// at once for the enlarged cell, and kept for the others until they are enlarged — a background cell
// must not take the screen. When NOTHING is enlarged, GridView enlarges the asking cell, as it does for
// a drawing; that enlargement is what then shows it here.
const paneCommands = createPaneCommandBox(fetchOpenCheck);
const expandedCheck = computed(() => (expandedSessionId.value ? (paneCommands.checks.value.get(expandedSessionId.value) ?? null) : null));

/** A file in the Files pane of the enlarged cell, in the view the agent asked for. Through
 *  openPaneFor, so a buffer open there is saved first and a save that fails keeps the pane put. A pane
 *  rooted somewhere else than the agent's directory is left alone: the path is relative to that. */
let latestShow = 0;
async function showInFilesPane(target: PaneTarget, cwd: string): Promise<void> {
  const uid = props.expandedUid;
  if (uid === null) return;
  const show = ++latestShow;
  const root = rootOfCell(uid);
  const stillWanted = (): boolean => show === latestShow && props.expandedUid === uid;
  if (!(await openPaneFor(uid, "files", stillWanted)) || !(await untilPaneRootedOn(root))) return;
  await nextTick();
  if (!stillWanted() || !filesOpen.value || !paneRootedHere({ host: paneHost.value, cwd: paneCwd.value }, cwd)) return;
  await filesPane.value?.showFile(target);
}

const showPendingFile = (sessionId: string): void => {
  const show = sessionId === expandedSessionId.value ? paneCommands.takeShow(sessionId) : undefined;
  if (show) void showInFilesPane(show, show.cwd);
};

const unsubscribePaneCommands = subscribeSession(PANE_COMMAND_CHANNEL, (data) => {
  if (!isPaneCommand(data)) return;
  paneCommands.offer(data);
  showPendingFile(data.sessionId);
});
onBeforeUnmount(() => unsubscribePaneCommands());

watch(
  expandedSessionId,
  async (sessionId) => {
    if (!sessionId) return;
    showPendingFile(sessionId);
    await paneCommands.hydrate(sessionId);
  },
  { immediate: true },
);
const unsubscribeCheckReconnect = onPubSubReconnect(() => {
  if (expandedSessionId.value) void paneCommands.hydrate(expandedSessionId.value);
});
onBeforeUnmount(() => unsubscribeCheckReconnect());

/** The card's close button: the agent is told, since it was asked to wait for the results. Closed even
 *  when the terminal cannot be typed into — putting it away is what the user asked for. */
function dismissExpandedCheck(): void {
  const check = expandedCheck.value;
  if (check) sendToPaneCell(checkClosedNotice(check));
  closeExpandedCheck();
}

function closeExpandedCheck(): void {
  const sessionId = expandedSessionId.value;
  const id = sessionId ? paneCommands.close(sessionId) : null;
  if (sessionId && id) void postCheckClosed(sessionId, id);
  giveBackEnlargement();
}

/** The results typed into the terminal as the user's next message. Kept on screen if the terminal
 *  cannot be typed into, so the answers are not lost. */
function sendCheck(answers: CheckAnswer[]): void {
  const check = expandedCheck.value;
  if (check && sendToPaneCell(checkSummary(check, answers))) closeExpandedCheck();
}

// None of the options fits, so the user says it in their own words (#1693). The dialog's own
// `Type something` row is a text FIELD: the host walks to it, types, and presses Enter, and the
// words come back as the ANSWER. Same route and same guards as the buttons — it is the same act.
async function sayInsteadOfChoosing(text: string): Promise<void> {
  const event = expandedQuestion.value;
  if (!event) return;
  // The pane is left standing until this succeeds. Closing first unmounts it, and the words the
  // user typed go with it — a refusal would then ask them to write the sentence again.
  const failure = await postWords(event.sessionId, event.toolUseId, text);
  if (!failure) {
    if (isHeldQuestion(event)) dropQuestion(event.sessionId);
    return;
  }
  // Unlike a button press, `closed` is NOT passed over in silence here: the user wrote a sentence,
  // and a pane that simply vanishes tells them nothing about where it went.
  answerFailure.value = { event, reason: failure };
}

// Answering the enlarged cell's dialog. The picks go to the host, which turns them into the
// keystrokes that drive the REAL dialog still on screen in the terminal underneath.
async function answerQuestion(picks: number[][]): Promise<void> {
  const event = expandedQuestion.value;
  if (!event) return;
  // Dropped BEFORE the keys go out: the pane must not be able to send a second sequence into a
  // dialog that is already closing, and this is the same drop the `done` event would do anyway.
  dropQuestion(event.sessionId);
  // The HOST checks that this dialog is still open and does the typing (#1685). It is the side
  // that knows — the user may have answered in the terminal a moment ago, with the close still
  // travelling — and doing both there makes them one step rather than two with a gap between.
  const failure = await postAnswer(event.sessionId, event.toolUseId, picks);
  // `closed` is the ordinary outcome of answering twice and needs nothing said. Anything else left
  // the dialog up, so put the buttons back — WITH the reason, since coming back unexplained means
  // pressing them again and failing the same way.
  if (!failure || failure === "closed") return;
  answerFailure.value = { event, reason: failure };
  await revealQuestion(event.sessionId);
}

// Where the collection pane wants this cell, or null when it wants nothing to do with it. Read
// straight from the claim rather than passed down as a prop: the pane is in another component tree
// (an overlay App.vue renders over this one), and what it hands over is a DOM node.
/** Where this cell belongs right now — the pane it was claimed by, the zoom area, or its tile. */
function placementOf(cell: { uid: number; session: string | null }): CellPlacement {
  return cellPlacement({ claimedByCollection: paneTargetFor(cell) !== null, zoomed: zoomed.value, expanded: cell.uid === props.expandedUid });
}

/** The pane's receptacle for this cell, when the collection pane is showing it.
 *
 *  A COMMAND cell is never eligible: the pane only ever claims a chat's session, and a command
 *  has none. */
function paneTargetFor(cell: { session: string | null; command?: unknown }): HTMLElement | null {
  const claim = collectionTerminalClaim.value;
  return claim && !cell.command && isLocalCellOf(cell, claim.sessionId) ? claim.el : null;
}

// GUI -> LLM for the cell the pane answers for (a submitted form's answer). App.vue routes this through the
// single view's Terminal ref; here the slot key is derivable from the uid, so the connection
// runtime can be addressed directly rather than threading a component ref through the Teleport.
function sendToPaneCell(text: string): boolean {
  const uid = paneCellUid.value;
  const key = uid === null ? null : slotOf(uid);
  return key === null ? false : conn.submitText(key, text);
}

// A card's draft for the agent (#3944): pasted into the pane's cell and NOT sent, so the user reads
// it, adds the instruction it is for and sends it. The draft carries a document's text verbatim, so
// control bytes go first: one could end the bracketed paste early, and a newline after it would submit.
function draftToPaneCell(text: string): boolean {
  const uid = paneCellUid.value;
  const key = uid === null ? null : slotOf(uid);
  const draft = sanitizeTerminalLines(text);
  return key !== null && draft !== "" && conn.pasteText(key, draft);
}

// Whether the terminal on screen takes the pane's inserts. A COMMAND cell's input is the running
// script's stdin, not a prompt, so a picked path or a draft is not offered there. Launcher cells
// are a program the user drives, and do take them.
const paneCellTakesInput = computed(() => props.cells.some((c) => c.uid === paneCellUid.value && !c.command));

// A path picked in the files pane's tree, typed at the cursor of the terminal on screen (#1859).
// `insertText`, not `submitText`: nothing is sent — the user reviews it and adds the sentence it
// belongs to, the same bargain a drop (#750) and a pasted screenshot (#938) already make.
//
// The ENLARGED cell, which is not always the one the pane is rooted at: the pane keeps the cell
// it is on when a re-root could not be saved out of. That is exactly why it is told `paneCellCwd`
// below — filesRowActions withholds the relative path when the two disagree, and the absolute one
// is right either way.
function insertIntoPaneCell(text: string): void {
  const uid = paneCellUid.value;
  if (uid === null || !paneCellTakesInput.value) return;
  const key = slotOf(uid);
  if (key !== null) conn.insertText(key, text);
}

// Does the pane cell's session have the drawing tools? Only the server knows: a grid cell
// reaches them through the user's own per-folder MCP config, and the server learns which groups
// a session has from the URLs it connects to.
//
// Re-asked on every expand, not only when the session id changes: a cell that has just started
// may not have connected its MCP client yet, and re-expanding is how a user retries anything.
const canvasAvailable = ref(false);
// Whether the answer above has come back yet for the CURRENT cell. Without it the panel says
// "not enabled for this session" for the moment between switching cells and the reply landing
// — a wrong explanation is worse than none, so nothing is claimed until it is known.
const canvasChecked = ref(false);
// A session can have something to SHOW without having the render MCP: a card the user opened
// themselves (#1374). The disabled button's reason — "the pane would open empty and never fill" —
// does not hold once one is there, so this re-opens the door in exactly that case, and only then.
const canvasHasCard = ref(false);
/** Whether the Canvas button can be pressed: the tools say so, or there is already a card. */
const canvasOpenable = computed(() => canvasAvailable.value || canvasHasCard.value);
// Whether this cell's directory registered the `data` MCP group, i.e. whether the agent beside
// the pane can manage collections at all. Answered from the SAME reply as the canvas question —
// one request, two groups — so the two buttons can never disagree about what a session has.
const collectionsAvailable = ref(false);

// Asked of the host a remote cell runs on (#3506), where its session's groups and cards are.
watch(
  [paneCellSessionOnHost, paneCellHost, paneCellUid],
  async ([sessionId, host]) => {
    canvasAvailable.value = false;
    canvasChecked.value = false;
    canvasHasCard.value = false;
    // A cell with no session has no MCP client and therefore no groups: no Collections button,
    // which is the honest answer rather than one that opens a pane the agent cannot act on.
    collectionsAvailable.value = false;
    if (!sessionId) return;
    // Asked beside the tools question rather than folded into it: `/api/tools` answers what the
    // session CAN draw, this answers what it already HAS. A failure here leaves the flag false —
    // the tools answer still decides, exactly as before this existed.
    void hasStoredCard(sessionId, host).then((has) => {
      if (isPaneSession(sessionId, host)) canvasHasCard.value = has;
    });
    try {
      const res = await fetchWithTimeout(pathOnHost(host, `/api/tools?sessionId=${encodeURIComponent(sessionId)}`));
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const body = await jsonBody(res);
      // THROWN rather than read as "no groups": jsonBody answers {} for a body that is truncated
      // or not JSON, and the catch below deliberately leaves `canvasChecked` false so a failure to
      // ASK is not recorded as an answer. Defaulting here would record one.
      if (!isUnknownArray(body.groups)) throw new Error("GET /api/tools → body has no groups array");
      // Late reply for a cell we have since walked away from would show the wrong button.
      if (!isPaneSession(sessionId, host)) return;
      // The GROUPS, not the tool names. Every cell here is a grid cell, so "has a canvas group"
      // is the whole question — and matching on a `present*` prefix would count
      // presentCollection, which belongs to `data` and draws nothing without the collection
      // store behind it.
      canvasAvailable.value = hasCanvasGroup(body.groups);
      collectionsAvailable.value = hasCollectionsGroup(body.groups);
      canvasChecked.value = true;
    } catch {
      // Unreachable server: no button rather than one that opens an empty panel. Left unchecked
      // so the panel does not blame the session for what is our own failure to ask.
      if (isPaneSession(sessionId, host)) {
        canvasAvailable.value = false;
        collectionsAvailable.value = false;
      }
    }
  },
  { immediate: true },
);

// The answer above is normally asked BEFORE it can be true: the browser is handed a session id
// while claude is still being spawned, so its MCP client has not connected yet. Waiting for the
// server to say so is what stops that first "no" from standing until the user collapses and
// re-expands the cell.
onToolGroupsAnnounced((announcement) => {
  if (announcement.host !== paneCellHost.value || announcement.sessionId !== paneCellSessionOnHost.value) return;
  // Only the announcement that actually carries groups says anything about them; the bare
  // "my MCP client is up" one is a cue to ask again, not an empty answer.
  if (!announcement.groups) return;
  canvasAvailable.value = hasCanvasGroup(announcement.groups);
  collectionsAvailable.value = hasCollectionsGroup(announcement.groups);
  canvasChecked.value = true;
});

// What EVERY cell type gets from the grid, whatever it is running — GridCellProps and
// GridCellEmits are already the shared contract in types, and the template used to re-spell both
// once per cell type. Bound as objects so the three cannot drift: a prop added to the contract and
// forgotten in one branch is a cell that quietly behaves differently from its neighbours.
//
// Deliberately NOT here: `uid` / `session` / `command` / `cwd`, which differ per cell type, and
// `@session`, which CommandCell does not declare (Vue warns about a listener no component emits).
const gridCellProps = (cell: Cell) => ({
  "data-uid": cell.uid,
  class: cellClass(cell.uid),
  expanded: cell.uid === props.expandedUid,
  // THIS cell's pane, not the one on screen: the header buttons say what this terminal has open,
  // and after #1378 two cells can disagree.
  rightPane: paneOf(cell.uid),
  paneShown: cell.uid === paneUid.value && paneOnScreen.value,
  // Both answers are asked for ONE session, the pane's cell's. Any other tile is unknown: Canvas
  // stays pressable there (the pane says so if it cannot draw), Collections stays hidden as it was.
  canvasAvailable: cell.uid === paneCellUid.value ? canvasOpenable.value : true,
  // The raw answer. The "an open pane must keep its only close" clause is CellChromeButtons'
  // own, where the button is rendered and where `rightPane` names that cell's pane rather than
  // the one the grid happens to be showing.
  collectionsAvailable: cell.uid === paneCellUid.value && collectionsAvailable.value,
  // Nothing to enlarge INTO while the collection pane is holding this cell: the pane wins over the
  // zoom (cellTeleport.ts), so the button would set a state nobody sees until they leave (#2001).
  hideExpand: placementOf(cell) === "collection",
  inCollectionPane: placementOf(cell) === "collection",
  conversationOpenable: placementOf(cell) !== "collection" && panesAllowedOn(cell.uid, "transcript"),
  zoomed: zoomed.value,
  home: props.home,
  // Grid-wide, so it is bound here rather than per cell type: every cell compares its own cwd
  // against it to know whether IT is the workspace, and a cell type left out of that comparison is
  // one that badges the workspace with the folder's name while its neighbour says WORKSPACE.
  defaultCwd: props.defaultCwd,
  // Not in the roster: its rows reorder by drag and ⋮, and the enlarged cell's left/right arrows
  // pointed across a list that runs top to bottom.
  reorderable: (props.reorderable ?? false) && !(zoomed.value && listMode.value),
  rowMenu: thumbnailMenu(cell.uid),
});

// A filmstrip thumbnail has no room for the header's controls, so it gets the roster row's ⋮
// instead: the same row data, the same menu, only reading left / right.
function thumbnailMenu(uid: number): RowMenuModel | null {
  if (!zoomed.value || listMode.value || uid === props.expandedUid) return null;
  const moves = { canUp: canMoveCell(props.cells, uid, -1), canDown: canMoveCell(props.cells, uid, 1), reorderable: props.reorderable ?? false };
  return rowMenuFor(
    props.listRows.find((row) => row.uid === uid),
    moves,
    slotConnected(uid),
  );
}
const gridCellEvents = (cell: Cell) => ({
  "toggle-expand": () => emit("toggle-expand", cell.uid),
  // Each carries the cell it was pressed on: a header button answers for ITS terminal, tiled or
  // enlarged, and after #1378 two cells can want different panes.
  "toggle-canvas": () => pressPane(cell.uid, "canvas"),
  "open-canvas": () => openCanvasFor(cell.uid),
  "open-files": () => openPaneFor(cell.uid, "files"),
  "new-here": () => allowedOn(cell.uid, "terminal-new-here") && emit("new-here", cell.uid),
  "toggle-tools": () => pressPane(cell.uid, "tools"),
  "toggle-prompts": () => pressPane(cell.uid, "prompts"),
  "toggle-transcript": () => pressPane(cell.uid, "transcript"),
  // "Show me", not a toggle: the button is pressed from inside the terminal, never to put it away.
  "open-transcript": () => openConversation(cell.uid),
  "toggle-collections": () => pressPane(cell.uid, "collections"),
  close: () => emit("close", cell.uid),
  move: (dir: -1 | 1) => emit("move", cell.uid, dir),
  attention: (waiting: boolean) => markAttention(cell.uid, waiting),
  status: (value: AttentionStatus) => emit("status", cell.uid, value),
});

// What the Canvas pane should say instead of its "ask Claude to draw something" hint. The pane
// outlives the cell it was opened on, so walking the zoom lands it on cells that can never fill
// it — a launcher or a command cell (no session), or a directory with no render MCP.
const canvasUnavailable = computed<"no-session" | "no-canvas-mcp" | null>(() => {
  if (!paneCellSessionOnHost.value) return "no-session";
  // `canvasOpenable`, not `canvasAvailable`: a card the user opened themselves is a thing to
  // render, and telling them the session cannot draw while their own document sits in the store
  // is both wrong and unactionable. The button and this message have to agree about that — they
  // did not, and the panel said "not enabled" over a card it had already been handed (#1374).
  if (canvasChecked.value && !canvasOpenable.value) return "no-canvas-mcp";
  return null;
});
type FilesPaneInstance = InstanceType<typeof FilesPane>;
const transcriptPane = ref<InstanceType<typeof TranscriptPane> | null>(null);

// Asked for from inside the terminal (#3650). Already open on this cell, it is read again from the
// newest turn: the pane is a snapshot, and whoever pressed this wants the latest of it.
function openConversation(uid: number): void {
  const alreadyOpen = paneUid.value === uid && rightPane.value === "transcript";
  void openPaneFor(uid, "transcript");
  if (alreadyOpen) void transcriptPane.value?.reload();
}
const filesPane = ref<FilesPaneInstance | null>(null);
// What the pane looked like in each cell, so coming back to a terminal doesn't mean opening
// the same three directories again. Saved state only — the buffer went to disk on the way out
// (or to the backup store), so there is nothing unsaved to carry.
//
// Keyed by uid, which is right for a live session and useless across a reload: the number is
// not the same one afterwards. So a SECOND copy goes to localStorage keyed by directory
// (#958). Reads are memory-first, which leaves everything about a live session unchanged —
// the directory layer only answers on a miss here, as on the first look after a reload.
//
// The memory copy is keyed by the directory too: a cell that moved to another directory or host
// must not get back the tree of the one it left, whose paths would be opened against the new root.
const paneStateByUid = new Map<string, FilesPaneState>();
const sessionPaneKey = (uid: number | null, dirKey: string | null): string => `${uid ?? -1} ${dirKey ?? ""}`;
const rememberPaneState = (uid: number | null): void => {
  const snapshot = uid !== null ? filesPane.value?.snapshot() : undefined;
  if (uid === null || !snapshot) return;
  // Filed under the directory the pane is ACTUALLY on, which is what it will be looked up by.
  const paneKey = dirKeyOf(paneHost.value, paneCwd.value);
  paneStateByUid.set(sessionPaneKey(uid, paneKey), snapshot);
  if (paneKey) remember(PANE_STATE_KEY, JSON.stringify(rememberPane(parsePaneStore(stored(PANE_STATE_KEY)), paneKey, snapshot)));
};

// A remembered directory is handed out at most ONCE per session. It describes what was on
// screen before the reload — not a default for every cell that happens to share the directory.
// Two terminals in the same repository is the ordinary case here, and without this the second
// one would inherit the first one's open file instead of starting on its own empty tree.
const claimedCwds = new Set<string>();

/** What to hand the pane for this cell: what it had this session, else — once — what this
 *  directory had before the reload. */
const claimPaneState = (uid: number | null, cwd: string | null): FilesPaneState | null => {
  const thisSession = paneStateByUid.get(sessionPaneKey(uid, cwd));
  if (thisSession) return thisSession;
  if (!cwd || claimedCwds.has(cwd)) return null;
  claimedCwds.add(cwd);
  return recallPane(parsePaneStore(stored(PANE_STATE_KEY)), cwd);
};
const paneState = ref<FilesPaneState | null>(null);
// The root the pane is ACTUALLY on. Normally `paneCellCwd`, but it stays behind when a re-root
// is declined over unsaved edits — and it, not `paneCellCwd`, is what the pane is handed, so a
// file opened from a tree that stayed put still resolves against the directory it came from.
const paneCwd = ref<string | null>(null);
// The remote host `paneCwd` is on, or null for this machine — set with it, so the two always name one directory.
const paneHost = ref<string | null>(null);
// After paneCwd and paneHost: replyStripSessionId reads both, and a watch reads its source at once.
watch(
  () => seenFromStrip(stripShown.value, { paneOnScreen: paneOnScreen.value && filesOpen.value, stripSession: replyStripSessionId.value }),
  (seen) => {
    if (seen !== null && replyFilesSeen.value.get(seen.session) !== seen.key) replyFilesSeen.value = new Map(replyFilesSeen.value).set(seen.session, seen.key);
  },
);

// Walking the zoom to another terminal moves the pane to that cell: which pane it shows is that
// cell's (paneByCell), and a files pane additionally re-roots — it deliberately ignores its `cwd`
// prop (see its defineExpose contract), so nothing else would move it. The buffer is saved first
// rather than asked about — the zoom moves from keys and filmstrip clicks, and a dialog on each of
// those would interrupt the very flow the pane is meant to sit beside.
//
// The input is `paneTargetUid`, not `expandedUid`: collapsing the zoom hands the target to
// `tiledPaneUid`, which is the cell the pane is already on, so the pane stays put, buffer and all.
// Reading `expandedUid` here instead would close the pane on every collapse — flushing an editor
// the user is coming straight back to.
// `rightPane` is a dependency too, not just an input: reopening a files pane on the cell it was
// closed on changes nothing else, and without it the pane would mount with no root and no
// remembered tree.
// Each run awaits the save, and a later run can finish first; only the latest may move the pane.
let rerootRun = 0;
// The latest run that has ended: a run newer than it is still saving, and will make the move itself.
let rerootEnded = 0;
// Bumped to run the move again after a save refused it: nothing else about the inputs has changed.
const rerootRetry = ref(0);
function retryRefusedMove(): void {
  if (rerootEnded === rerootRun) rerootRetry.value++;
}
// Bumped when a re-root run ends, moved or not: what a click on the tiled grid waits for before it
// opens its file (untilPaneRootedOn).
const rerootSettled = ref(0);
// The cell a conversation was just asked for on, from another cell (see openPaneFor).
let conversationAskedOnArrival: number | null = null;
watch(
  [paneTargetUid, () => cwdOf(paneTargetUid.value), () => hostOf(paneTargetUid.value), rightPane, rerootRetry],
  async ([uid, targetCwd]) => {
    const run = ++rerootRun;
    try {
      const conversationAsked = conversationAskedOnArrival === uid;
      conversationAskedOnArrival = null;
      // A target that is not among the cells this grid was handed — a tiled pane's cell on another
      // page — has no directory of its own, and `cwdOf` would answer the grid's default for it.
      if (uid === null || cellOf(uid) === undefined) return;
      const sameCell = paneUid.value === uid;
      // Nothing moved: same cell, and it still reports the same directory on the same host.
      if (sameCell && paneCwd.value === targetCwd && paneHost.value === hostOf(uid)) return;
      // A pane with no root yet is about to mount against this cell: it reads the root and its
      // `initial-state` on its own, and there is no buffer behind it to save.
      const firstShowing = !paneHasTree();
      // Leaving a files pane unmounts its editor whether the next cell shows another pane or none,
      // so it is flushed on every path — the same rule as switching panes by hand. Nothing to fall
      // back on means staying put: the pane keeps the cell and root it is on, which its header names.
      const wasFiles = filesOpen.value && !firstShowing;
      if (wasFiles && (await filesPane.value?.flush()) === false) return;
      if (run !== rerootRun) return;
      // On EVERY re-root, not only a move to another cell: a terminal that changed directory is
      // leaving that tree behind too, and the snapshot is what the directory layer restores from
      // when anything comes back to it (Codex review). A pane with no root yet has nothing to file.
      if (!firstShowing) rememberPaneState(paneUid.value);
      // A takeover was asked for on the cell it was on; the next cell's pane, a restored conversation
      // included, starts beside its terminal unless the conversation was asked for there.
      if (paneUid.value !== uid) paneExpanded.value = conversationAsked;
      paneUid.value = uid;
      tiledPaneUid.value = uid;
      restoreSessionPane(uid);
      paneCwd.value = targetCwd;
      paneHost.value = hostOf(uid);
      paneState.value = claimPaneState(uid, dirKeyOf(paneHost.value, targetCwd));
      // Only when the files pane STAYS the pane. Arriving at one mounts it fresh, which reads the
      // new root and `initial-state` on its own; leaving one has nothing left to reload.
      if (!wasFiles || !filesOpen.value) return;
      await nextTick(); // the pane reads its `cwd` prop when reloading, so let the new one land
      filesPane.value?.reload();
    } finally {
      if (run === rerootRun) rerootEnded = run;
      rerootSettled.value++;
    }
  },
  { immediate: true },
);

// The pane's SECOND entrance (#910): a file path clicked in terminal output, offered here
// before it falls back to a new tab or the full-screen view. Whether this grid can show it is
// `paneCanShowClick`; all that is left here is doing it.
function openClickedPath(
  cwd: string,
  pathRel: string,
  location: FileLocation | undefined,
  newTab: boolean,
  session: string | null,
  host: string | null,
): boolean {
  // On the tiled grid the click opens the pane beside its own cell (#3238), as that cell's menu would.
  const beside = paneToOpenBeside({ zoomed: zoomed.value, fileLinkOpensPane: isFileLinkOpensPaneEnabled() }, cellOfClick(session, host), cwd, host);
  if (beside !== null) {
    void showClickedPathBeside(rootOfCell(beside), pathRel, location, newTab);
    return true;
  }
  const state = {
    roomForPane: zoomed.value || tiledPane.value,
    paneCellCwd: paneCellCwd.value,
    paneCwd: paneCwd.value,
    paneHost: paneHost.value,
  };
  if (!paneCanShowClick(state, cwd, host)) return false;
  void showClickedPath(pathRel, location, newTab);
  return true;
}

// A session id is unique only on its host: a remote cell can carry the id of a local one (#4157).
const cellOfClick = (session: string | null, host: string | null): Cell | undefined =>
  session === null ? undefined : props.cells.find((cell) => cell.session === session && (cell.remoteHost ?? null) === host);

/** The tiled grid's `showClickedPath` (#3238): put the pane beside the clicked cell first — the cell
 *  menu's move, which saves the pane it leaves — and open the file once the re-root has landed there,
 *  since the pane reads the file against the root it is on. A move that did not land (the save
 *  failed) opens nothing, exactly as the menu would have moved nothing. */
async function showClickedPathBeside(root: CellRoot, pathRel: string, location: FileLocation | undefined, newTab: boolean): Promise<void> {
  if (!(await openPaneFor(root.uid, "files")) || !(await untilPaneRootedOn(root))) return;
  await nextTick();
  await filesPane.value?.openFile(pathRel, location, newTab);
}

/** A cell, with the directory and host it had when a request for it was checked. */
interface CellRoot {
  uid: number;
  cwd: string | null;
  host: string | null;
}
const rootOfCell = (uid: number): CellRoot => ({ uid, cwd: cwdOf(uid), host: hostOf(uid) });
const paneIsAt = (root: CellRoot): boolean => paneUid.value === root.uid && paneCwd.value === root.cwd && paneHost.value === root.host;

/** Whether the pane is rooted at `root` — the directory and host the request was checked against —
 *  once no re-root run is left saving. Any run's end is not enough: an older one can end while the
 *  newest still saves, and a cell that moved on would have a path read under a directory it was not
 *  written against. */
function untilPaneRootedOn(root: CellRoot): Promise<boolean> {
  return new Promise((resolve) => {
    const settled = (): boolean => {
      if (rerootEnded !== rerootRun) return false;
      resolve(paneIsAt(root));
      return true;
    };
    // After the tick, so a move this request just asked for has started its run.
    void nextTick(() => {
      if (settled()) return;
      const stop = watch(rerootSettled, () => {
        if (settled()) stop();
      });
    });
  });
}

async function showClickedPath(pathRel: string, location: FileLocation | undefined, newTab: boolean): Promise<void> {
  if (!filesOpen.value) showFilesPane();
  // Let the pane mount and the re-root watcher put paneCwd under it — the pane resolves the
  // path against that prop, so opening any earlier would read it from the wrong directory.
  await nextTick();
  await filesPane.value?.openFile(pathRel, location, newTab);
}

onMounted(() => setFilesPaneOpener(openClickedPath));
// A stale opener would point at a pane that no longer exists and report success for a click
// nothing acted on — the path would then simply not open anywhere.
onBeforeUnmount(() => setFilesPaneOpener(null));

// Reloading is the case #958 is about, and nothing else snapshots on the way out: the state is
// otherwise written only when the pane closes or re-roots, so a reload would restore whatever
// the user last walked away from rather than what is on screen. `pagehide` rather than
// `beforeunload` — it also fires when the tab is put in the back/forward cache.
const snapshotOnLeave = (): void => rememberPaneState(paneUid.value);
onMounted(() => window.addEventListener("pagehide", snapshotOnLeave));
onBeforeUnmount(() => window.removeEventListener("pagehide", snapshotOnLeave));

// `available` is passed only by the roster splitter, which knows the row's NEW width before the
// browser has laid it out — reading the DOM mid-drag measures the row as it was a frame ago, and
// the pane then keeps a width the row no longer has.
function setPaneWidth(width: number, available = rowWidth()): void {
  rowWidthNow.value = available;
  // Before the row is laid out there is nothing to clamp against, and clamping against zero
  // would "correct" the width to a negative one.
  if (available <= 0) return;
  paneWidth.value = clampPaneWidth(width, available);
}
// Dragging LEFT grows the file pane: it lies AFTER its separator.
const onSplitterDown = dragSplitter({
  axis: (e) => e.clientX,
  size: () => paneWidth.value,
  resize: (start, travel) => setPaneWidth(start - travel),
  key: PANE_WIDTH_KEY,
  remember,
});
// The keys act on the TERMINAL's width (ArrowLeft shrinks it, growing the pane), which is what
// splitterKeyWidth speaks — the pane's width is the remainder. Returning null means the key
// isn't ours, and the separator must not swallow Tab or Escape.
function onSplitterKey(e: KeyboardEvent): void {
  const available = rowWidth();
  const next = splitterKeyWidth(e.key, available - paneWidth.value, available);
  if (next === null) return;
  e.preventDefault();
  setPaneWidth(available - next);
  remember(PANE_WIDTH_KEY, String(paneWidth.value));
}
// A window that shrank below the two floors would otherwise leave the pane wider than the row.
// Every pane shares the one width, so the clamp is not the files pane's alone.
const paneOpen = computed(() => rightPane.value !== null);
const reclampPane = () => paneOpen.value && setPaneWidth(paneWidth.value);
onMounted(() => window.addEventListener("resize", reclampPane));
onBeforeUnmount(() => window.removeEventListener("resize", reclampPane));

// A width restored from storage was clamped against WHATEVER row existed when it was stored —
// a wider window, or the other zoom mode. Re-clamp once the row is actually on screen, or a
// remembered 900px opens against a 1000px row and leaves the terminal 100px wide.
watch([paneOpen, zoomed, tiledPane, () => listMode.value], async ([open, isZoomed, isTiled]) => {
  if (!open || !(isZoomed || isTiled)) return;
  await nextTick();
  setPaneWidth(paneWidth.value);
});

const stage = ref<HTMLElement | null>(null);
useInertWhileCovered(stage, {
  enlargedUid: () => props.expandedUid,
  lentUid: () => props.cells.find((cell) => placementOf(cell) === "collection")?.uid ?? null,
  allUids: () => props.listRows.map((row) => row.uid),
  awaited: () => waitsForHost(props.cells, props.goneTo ?? null),
  focus: (uid) => {
    const key = slotOf(uid);
    if (key !== null) conn.focus(key);
  },
});

// The other two splitters beside an enlarged cell: the roster's width in list mode, and the
// thumbnail strip's height in strip mode (#1077). Both divide the STAGE — the file pane divides
// the row inside it — so they are measured from `stage` rather than `zoomRow`.
//
// The roster sits BEFORE its terminal and the strip AFTER, which is the whole reason
// splitterKeySize is told which side the terminal is on: an arrow key that moved the separator
// the opposite way from the pointer would be worse than no keyboard support.
const ROSTER_WIDTH_KEY = "roster_width";
const STRIP_HEIGHT_KEY = "strip_height";
const ROSTER_WIDTH_DEFAULT = 360;
const STRIP_HEIGHT_DEFAULT = 150;
const rosterWidth = ref(Number(stored(ROSTER_WIDTH_KEY)) || ROSTER_WIDTH_DEFAULT);
// The roster folded to a rail of status dots (#3271), remembered per browser like its width: it is
// about how much of THIS screen the terminal gets. The width is kept while folded, for unfolding.
const ROSTER_COLLAPSED_KEY = "roster_collapsed";
const RAIL_WIDTH_PX = 40;
const rosterCollapsed = ref(stored(ROSTER_COLLAPSED_KEY) === "1");
// The menu that asked was in the branch this swaps out, so the focus would fall to <body>; it goes
// to the same session on the other side instead — its rail dot, or its row.
function setRosterCollapsed(collapsed: boolean, uid: number | null): void {
  rosterCollapsed.value = collapsed;
  remember(ROSTER_COLLAPSED_KEY, collapsed ? "1" : "0");
  void nextTick(() => rosterRoot.value?.querySelector<HTMLElement>(`[data-uid="${uid}"]`)?.focus({ preventScroll: true }));
}
/** What the roster takes from the row: nothing in office mode, which leaves the roster out. */
const rosterShare = (): number => (officeMode.value ? 0 : shownRosterWidth());
const shownRosterWidth = (): number => (rosterCollapsed.value ? RAIL_WIDTH_PX : rosterWidth.value);
const stripHeight = ref(Number(stored(STRIP_HEIGHT_KEY)) || STRIP_HEIGHT_DEFAULT);
// Each stage splitter divides what is left after its own separator (see SEPARATOR_PX).
const stageWidth = () => Math.max(0, (stage.value?.clientWidth ?? 0) - SEPARATOR_PX);
const stageHeight = () => Math.max(0, (stage.value?.clientHeight ?? 0) - SEPARATOR_PX);

// What has to survive to the RIGHT of the roster. The file pane is allowed to be squeezed to
// nothing — it is the yielding side of its own splitter and reopens at whatever width is left —
// but its separator is real estate that exists whenever it is open, so the terminal's floor has
// to be stated on top of it. Without this the roster happily takes the pane's separator too and
// the terminal lands a few pixels under its minimum.
// While the canvas is full-width there is no terminal beside it and no separator between them, so
// what has to survive to the right of the roster is the canvas's own floor and nothing else.
const rosterFloors = computed(() => {
  if (paneFull.value) return { primary: MIN_GUI, secondary: MIN_ROSTER };
  return { primary: MIN_TERMINAL + (rightPane.value ? PANE_CHROME_PX : 0), secondary: MIN_ROSTER };
});
// Mirrored into refs for the same reason paneMax is: a plain call would not re-render the
// separator's announced range when the stage resizes.
const stageWidthNow = ref(0);
const stageHeightNow = ref(0);
const rosterMax = computed(() => Math.max(0, stageWidthNow.value - rosterFloors.value.primary));
const rosterMin = computed(() => Math.min(MIN_ROSTER, rosterMax.value));
const stripMax = computed(() => Math.max(0, stageHeightNow.value - MIN_TERMINAL_HEIGHT));
const stripMin = computed(() => Math.min(MIN_STRIP, stripMax.value));

function setRosterWidth(width: number): void {
  const available = stageWidth();
  stageWidthNow.value = available;
  if (available <= 0) return; // nothing to clamp against yet; see setPaneWidth
  rosterWidth.value = clampSecondary(width, available, rosterFloors.value);
  // The row the terminal shares with the file pane is what the roster just took from, so the
  // pane is re-clamped against the width the row is ABOUT to have. Computed rather than measured
  // for the reason setPaneWidth's parameter exists.
  // Skipped while the canvas is full-width: it is not sharing the row with a terminal, so its
  // remembered split width has nothing to be re-clamped against and must survive the drag intact.
  if (rightPane.value && !paneFull.value) setPaneWidth(paneWidth.value, available - rosterShare() - PANE_CHROME_PX);
}

// Both floors change under a full-width transition, so both geometries are re-clamped after it.
// GOING FULL, the roster's floor rises from the terminal's to the pane's (MIN_GUI is the larger),
// so a roster already at its old maximum would leave the pane under its minimum. COMING BACK, a
// roster widened while the pane was full has taken room the split row needs, and the paneWidth
// waiting to be restored was clamped against the row as it was BEFORE that — restoring it
// unclamped is what squeezes the terminal to nothing. Reported by Codex on PR #1333.
//
// The pane is re-clamped only on the way back: while it is full its remembered split width is not
// in play, and clamping it against a row it does not currently share would shrink it for nothing.
watch(paneFull, async (full) => {
  await nextTick();
  // In list mode setRosterWidth re-clamps the pane itself, from the width it COMPUTES for the row
  // rather than one measured off a row the browser may not have laid out yet — the same reason
  // setPaneWidth takes an `available` parameter at all. Strip mode has no roster, so there the
  // pane is re-clamped directly.
  if (listMode.value) setRosterWidth(rosterWidth.value);
  else if (!full) setPaneWidth(paneWidth.value);
});

function setStripHeight(height: number): void {
  const available = stageHeight();
  stageHeightNow.value = available;
  if (available <= 0) return;
  stripHeight.value = clampSecondary(height, available, TERMINAL_STRIP);
}

// Dragging RIGHT grows the roster: it lies BEFORE its separator.
const onRosterSplitterDown = dragSplitter({
  axis: (e) => e.clientX,
  size: () => rosterWidth.value,
  resize: (start, travel) => setRosterWidth(start + travel),
  key: ROSTER_WIDTH_KEY,
  remember,
});

// Dragging DOWN shrinks the strip: it lies AFTER its separator.
const onStripSplitterDown = dragSplitter({
  axis: (e) => e.clientY,
  size: () => stripHeight.value,
  resize: (start, travel) => setStripHeight(start - travel),
  key: STRIP_HEIGHT_KEY,
  remember,
});

// The keys speak the TERMINAL's size (the primary), like the file pane's; each stored size is
// the remainder.
function onRosterSplitterKey(e: KeyboardEvent): void {
  const available = stageWidth();
  const next = splitterKeySize(e.key, available - rosterWidth.value, available, rosterFloors.value, "horizontal", "after");
  if (next === null) return;
  e.preventDefault();
  setRosterWidth(available - next);
  remember(ROSTER_WIDTH_KEY, String(rosterWidth.value));
}

function onStripSplitterKey(e: KeyboardEvent): void {
  const available = stageHeight();
  const next = splitterKeySize(e.key, available - stripHeight.value, available, TERMINAL_STRIP, "vertical", "before");
  if (next === null) return;
  e.preventDefault();
  setStripHeight(available - next);
  remember(STRIP_HEIGHT_KEY, String(stripHeight.value));
}

// Same reason the pane re-clamps: a size restored from storage was clamped against whatever
// stage existed when it was stored, and a window can have shrunk since.
//
// Opening a right-hand pane moves the roster's floor too (PANE_CHROME_PX), which is why
// `rightPane` is watched below: a roster already sitting at its old maximum would otherwise stay
// there and leave the terminal a few pixels under its minimum until something else nudged it.
const reclampStage = () => {
  if (!zoomed.value) return;
  if (listMode.value) setRosterWidth(rosterWidth.value);
  else setStripHeight(stripHeight.value);
};
onMounted(() => window.addEventListener("resize", reclampStage));
onBeforeUnmount(() => window.removeEventListener("resize", reclampStage));
watch([zoomed, () => listMode.value, officeMode, rightPane, rosterCollapsed], async () => {
  await nextTick();
  reclampStage();
});

// The cells currently flying between slots. Also gates the stylesheet: the cells not in
// flight fade in under them, and the stage stops taking clicks until the batch lands.
const flippingUids = ref<Set<number>>(new Set());
// One expand/collapse is one batch. A newer batch cancels every animation the last one
// still had running, so a fast double-click never leaves a cell stranded mid-transform.
let running: Animation[] = [];

const cellEl = (uid: number) => stage.value?.querySelector<HTMLElement>(`[data-uid="${uid}"]`) ?? null;

// Measure every currently-rendered cell's slot, dropping any the layout has parked
// off-screen. Taken once before the patch and once after; flipPairs keeps only the cells
// on-screen in BOTH, so a cell hidden in one layout (cockpit list mode parks the grid at
// left:-99999px) fades rather than flying across the viewport. Each survivor flies from
// its own old slot.
function measureCells(uids: number[]): Map<number, DOMRect> {
  const rects = new Map<number, DOMRect>();
  for (const uid of uids) {
    const el = cellEl(uid);
    if (!el) continue;
    const rect = el.getBoundingClientRect();
    if (onScreen(rect, window.innerWidth, window.innerHeight)) rects.set(uid, rect);
  }
  return rects;
}

function flipCells(before: Map<number, DOMRect>) {
  // Cancel the previous batch FIRST: a transform still on a cell would move its box, so
  // the `after` measurement below has to read resting layout, not a mid-flight rect.
  running.forEach((a) => a.cancel());
  running = [];
  flippingUids.value = new Set();

  const after = measureCells([...before.keys()]);
  const animations = flipPairs(before, after)
    .map(({ uid, first, last }) => {
      const el = cellEl(uid);
      const frames = el && flipKeyframes(first, last);
      return el && frames ? { uid, anim: el.animate(frames, { duration: FLIP_MS, easing: FLIP_EASING }) } : null;
    })
    .filter((x): x is { uid: number; anim: Animation } => x !== null);
  if (!animations.length) return;

  const batch = animations.map((a) => a.anim);
  running = batch;
  flippingUids.value = new Set(animations.map((a) => a.uid));
  const settle = () => {
    if (running !== batch) return; // a newer batch took over — it owns the class now
    running = [];
    flippingUids.value = new Set();
  };
  // The batch shares one duration + easing, so the last to finish settles them all.
  void Promise.allSettled(batch.map((a) => a.finished)).then(settle);
}

// Pre-flush, so the cells are still in the slots they are leaving when we measure them.
// EVERY rendered cell is measured, not just the one being zoomed, so the filmstrip cells
// slide into place alongside it instead of snapping.
watch(
  () => props.expandedUid,
  (to, from) => {
    if (!shouldFlipZoom(to, from, window.matchMedia("(prefers-reduced-motion: reduce)").matches)) return;
    const before = measureCells(props.cells.map((c) => c.uid));
    void nextTick(() => flipCells(before));
  },
);

// Keep the roster scrolled to whichever terminal is enlarged. Without this, moving the zoom
// from the keyboard highlights a row that is off-screen in a list of every session, so the
// one list meant to say "here is where you are" says nothing.
const rosterRoot = useTemplateRef<HTMLElement>("roster");
watch(
  () => props.expandedUid,
  (uid) => {
    if (uid === null) return;
    void nextTick(() => {
      const aside = rosterRoot.value;
      const row = aside?.querySelector(`[data-uid="${uid}"]`);
      // The stove covers the top of the list, and `nearest` would count a row under it as in view.
      const stoveHeight = aside?.querySelector<HTMLElement>('[data-testid="roster-stove"]')?.offsetHeight ?? 0;
      aside?.style.setProperty("scroll-padding-top", `${stoveHeight}px`);
      // `nearest` so a row already in view is left alone — re-centring on every step would
      // make the list jump under a user who can already see what they picked.
      row?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    });
  },
);

// Dragging a roster row to an arbitrary slot (#2126). The ⋮ menu's up/down stays — it is the
// keyboard route, and a drag cannot be one.
//
// The DRAG SOURCE is the row's header bar: a press that turns into a drag fires no click, so the
// header can carry the reorder and stay the click that swaps which terminal is enlarged. A separate
// handle beside the ⋮ read as a second menu. The DROP TARGET is the aside, for the reason
// commitRosterDrag gives.
//
// What the drag SHOWS is the list itself, reordered live and animated into place — not a marker
// drawn beside it. An insertion bar was built first and is gone: the roster's own chrome already
// spends its border, its ring and its background on status and on "you are here"
// (rosterAlertClasses.ts), so a fourth mark competed with three that were already saying something,
// and it could not answer "where does that leave the others" at all. Moving the rows answers both.

// How long a row takes to slide to its new place. Short: the pointer is still moving over the list
// while it runs, and a slower slide means the geometry the next dragover measures is further from
// where the rows are going to be.
const ROSTER_MOVE_MS = 180;
// The roster re-orders for TWO reasons and only one of them should move. A drag is the user placing
// a row, so the slide is what says where it went. An `auto` / `priority` re-sort is the list
// re-ranking ITSELF on a status change, and motion there is spent against a budget this roster keeps
// deliberately small — rosterAlertClasses.ts rations it to the one blinking state, because a working
// row is already animating a spinner. So the move class is live only while a drag is; the other
// class names a transition of none, which is what stops Vue FLIPping the re-sort at all.
const ROSTER_MOVE_CLASS = "transition-transform duration-[var(--roster-move-ms)] ease-out motion-reduce:transition-none";
const ROSTER_STILL_CLASS = "transition-none";
const dragUid = ref<number | null>(null);
// The slot the pointer currently names, or null before it has named one. The uid inside it is what
// moveCellBefore takes: the row this one lands in front of, or null for the end of the list.
const rosterDrop = ref<{ beforeUid: number | null } | null>(null);
// The rows as the drop would leave them. `reorderBefore` is the same function the state reducer
// applies (gridTabs.ts), so the preview cannot describe a move the drop does not make.
const rosterRows = computed(() => {
  const uid = dragUid.value;
  const drop = rosterDrop.value;
  return uid === null || !drop ? props.listRows : reorderBefore(props.listRows, uid, drop.beforeUid);
});
const rosterUids = computed(() => rosterRows.value.map((r) => r.uid));
// A right-click on a row opens that row's ⋮ menu at the pointer (#2299). A fresh object per click,
// so a second right-click on the same row moves the open menu to the new spot.
const rowMenuAt = ref<{ uid: number; point: MenuPoint } | null>(null);
// Unread/read goes down the cell's own socket; the server's activity row then recolours the row.
// So it is offered only while that socket is open — otherwise the press would silently do nothing.
const markAttention = (uid: number, waiting: boolean) => {
  const key = slotOf(uid);
  if (key !== null) conn.sendAttention(key, waiting);
};
const slotView = (uid: number) => {
  const key = slotOf(uid);
  return key === null ? undefined : conn.connView.get(key);
};
const slotConnected = (uid: number) => slotView(uid)?.status === "connected";
// The enlarged row too: its terminal is beside the list, and a row that grew when clicked would move the others.
const isOneLine = (row: CockpitRow): boolean => cockpitIdleOneLine.value && row.status === "idle";
// On the row, not on the name inside it: the row is what the keyboard focuses. The path comes first
// because a name can be a whole prompt, and the tip clips what runs past its height.
const oneLineTip = (row: CockpitRow): string | undefined => (isOneLine(row) && row.name ? [row.cwd, row.name].filter(Boolean).join("\n") : undefined);
const sessionOf = (uid: number): string | null => cellOf(uid)?.session ?? null;
const rowQuiet = (row: CockpitRow): boolean =>
  hasGoneQuiet({ status: row.status, isAgent: row.agent !== "shell", isSilent: slotView(row.uid)?.isSilent ?? false });
// An agent started by hand inside a shell can still wait for the user, and that outranks the heat.
const programRowBurner = (row: CockpitRow): Burner | null =>
  row.status === "blocked" || row.status === "done" ? null : burnerOfProgram(slotView(row.uid), sessionOf(row.uid));
const rowBurner = (row: CockpitRow): Burner | null =>
  row.agent === "shell"
    ? programRowBurner(row)
    : burnerOf({ sessionId: sessionOf(row.uid), status: row.status, inBackground: row.inBackground, ...effortOfView(slotView(row.uid)) });
const STOVE_FOLDED_KEY = "stove_folded";
const stoveFolded = ref(stored(STOVE_FOLDED_KEY) === "1");
const setStoveFolded = (folded: boolean): void => {
  stoveFolded.value = folded;
  remember(STOVE_FOLDED_KEY, folded ? "1" : "0");
};
const stove = computed<StoveProject[]>(() => {
  if (!cockpitStove.value || rosterCollapsed.value) return [];
  const projects = stoveOf(
    props.listRows.map((row) => ({ ...row, burner: rowBurner(row) })),
    props.expandedUid,
  );
  return showsStove(projects) ? projects : [];
});
// Folded, the item itself is what the keyboard reaches, so its words carry the burner's too.
const railStatus = (row: CockpitRow): string => {
  const burner = rowBurner(row);
  const said = burner ? burnerLabel(burner, t) : t(rosterStatusKey(row.status, row.inBackground));
  return rowQuiet(row) ? [said, t("status.quiet", { minutes: QUIET_AFTER_MINUTES })].join("\n") : said;
};
// The burner's words first: a title can be a whole prompt, and the tip clips what runs past its height.
const railTip = (row: CockpitRow): string => (rowBurner(row) ? [railStatus(row), row.title].filter(Boolean).join("\n") : row.title);

const endRosterDrag = () => {
  dragUid.value = null;
  rosterDrop.value = null;
  window.removeEventListener("keydown", onRosterDragKey);
};

function onRowDragStart(event: DragEvent, uid: number) {
  if (!props.reorderable) return;
  endRosterDrag(); // a drag that somehow never ended must not leave its target for this one to commit
  dragUid.value = uid;
  window.addEventListener("keydown", onRosterDragKey);
  const dt = event.dataTransfer;
  if (!dt) return;
  dt.effectAllowed = "move";
  // Firefox starts no drag at all unless the transfer carries something.
  dt.setData("text/plain", String(uid));
  // Without this the ghost is the 16px handle; the row it came from says what is being moved.
  const row = event.target instanceof HTMLElement ? event.target.closest<HTMLElement>('[data-testid="cockpit-row"]') : null;
  if (row) dt.setDragImage(row, 16, 16);
}

// The rows' boxes, in the order they are ON SCREEN — which after a preview move is not the order the
// props came in. Read from the DOM, since a scroll or a resize moves them.
//
// `offsetTop` / `offsetHeight` rather than `getBoundingClientRect`, and that distinction is the
// whole point: the FLIP animation moves a row with a TRANSFORM, which the rect reports and the
// offsets do not. Measured with the rect, a pointer held still during the 180ms slide was tested
// against boxes that were still moving, and the slot it named changed under it — the roster showed
// one order and the drop committed another. The offsets are the SETTLED layout, which is where the
// rows are going and what the drop will mean.
function rosterRowBoxes(): RowBox[] {
  const aside = rosterRoot.value;
  if (!aside) return [];
  // `relative` on the aside makes it the rows' offsetParent, so offsetTop is measured from its own
  // padding box; the rect and the scroll turn that back into viewport coordinates.
  const base = aside.getBoundingClientRect().top - aside.scrollTop;
  const rows = aside.querySelectorAll<HTMLElement>('[data-testid="cockpit-row"]');
  return Array.from(rows, (row) => ({ top: base + row.offsetTop, height: row.offsetHeight }));
}

// The drag is watched on the ASIDE rather than per row: events bubble to it, it never moves, and
// which row the pointer is over is a measurement (`dropSlot`) rather than an event target — which
// it has to be, because the preview moves the rows around under the pointer.
function onRosterDragOver(event: DragEvent) {
  const uid = dragUid.value;
  if (uid === null) return; // someone else's drag (a file, say) — leave it to its own handler
  event.preventDefault(); // required for `drop` to fire at all
  if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
  // Measured on EVERY dragover, with no cache keyed on the pointer. One was tried and is a bug: the
  // rows move for reasons the pointer knows nothing about — Chrome auto-scrolls an overflowing
  // roster while you hold still near its edge, and the splitter resizes it — so a cache keyed on
  // `clientY` goes stale exactly when the geometry changes and the pointer does not. The reads are
  // one rect plus an `offsetTop` per row, inside a single event, which costs one layout pass.
  const slot = dropSlot(rosterRowBoxes(), event.clientY);
  if (!slot) return;
  const beforeUid = dropBeforeUid(rosterUids.value, slot.index, slot.after);
  // A slot the cell may not occupy, and its own slot, both LEAVE THE PREVIEW ALONE rather than
  // collapsing it — a refusal that snapped the list back would make holding the pointer over a
  // forbidden gap flicker the whole roster.
  if (canDropCellBefore(props.cells, uid, beforeUid)) rosterDrop.value = { beforeUid };
}

// Commit the slot the preview is showing. The reducer refuses a destination that changes nothing,
// so a drag back to where it started costs no state update.
//
// THE COMMIT CANNOT HANG OFF `drop` ALONE, and that cost a round in a real browser. A drop only
// fires on the element the browser calls the current target, and that is re-hit-tested as the drag
// moves — so re-ordering the list puts a DIFFERENT row under a pointer that has not moved, the row
// that accepted the last dragover is not the one released on, and the browser leaves it (a
// `dragleave` naming no relatedTarget) and ends with NO `drop` at all. The preview snapped back and
// the reorder was lost: a gesture that visibly worked and did nothing, with nothing erroring and
// every unit test green.
//
// `dragend` is the event that always arrives, so it commits too — whichever comes first wins, since
// the first one clears the state the second reads. Making the rows `pointer-events-none` so the
// aside stays the drop target was tried instead and is worse: the drag SOURCE loses hit-testing
// mid-gesture, which stalled the drag outright under Chrome driven by Playwright.
function commitRosterDrag() {
  const uid = dragUid.value;
  const beforeUid = rosterDrop.value?.beforeUid;
  endRosterDrag();
  if (uid === null || beforeUid === undefined) return;
  emit("move-before", uid, beforeUid);
}

function onRosterDrop(event: DragEvent) {
  if (dragUid.value === null) return;
  event.preventDefault();
  commitRosterDrag();
}

// Escape cancels a drag, and `dragend` reports it exactly as it reports a drop the browser
// declined — same type, same `dropEffect: "none"`. So the key is watched instead: dropping the
// target leaves `dragend` with nothing to commit.
function onRosterDragKey(event: KeyboardEvent) {
  if (event.key === "Escape") rosterDrop.value = null;
}
// A grid torn down mid-drag gets no `dragend`, and the key listener is on the window.
onBeforeUnmount(endRosterDrag);

// Leaving the list puts the rows back where they were, so `dragend` finds nothing to commit.
//
// Two leaves are not leaves. Moving between two rows is one: the aside is what `relatedTarget`
// reports in the channel between them. The other is a leave naming NO element, which is what the
// browser reports for the RELEASE itself — read as "gone", it wiped the target a beat before the
// commit read it, and the drop did nothing.
//
// But a leave naming no element is ALSO what exiting the window reports, and that one IS a leave:
// treating the two alike let a drag carried out of the browser and let go there commit the last
// slot the roster had shown. The pointer is what separates them — the release happens where the
// pointer is, and the window exit does not.
function onRosterDragLeave(event: DragEvent) {
  const to = event.relatedTarget;
  if (to instanceof Node) {
    if (rosterRoot.value?.contains(to)) return;
  } else if (pointerInside(rosterRoot.value?.getBoundingClientRect(), event.clientX, event.clientY)) {
    return;
  }
  rosterDrop.value = null;
}
</script>

<template>
  <!-- `flex-row!` because the scoped `.stage` rule's column outranks a plain utility. -->
  <div
    ref="stage"
    class="stage"
    :class="{ zoomed, listmode: listMode, flipping: flippingUids.size > 0, 'flex-row!': tiledPane }"
    :style="flipVars"
    @focusin="onFocusIn"
  >
    <!-- Cockpit roster: a tall text row per cell (status / dir / memo / summary / prompt / latest
         reply). Click a row to swap which terminal is enlarged.
         The 9px gap is 5px of visible channel plus the 2px ring every row paints on each side
         (rosterAlertClasses). At the old 5px two neighbours' rings came within a pixel of each
         other and the column read as one fused block.

         `pr-0` is deliberate, and the right gutter is on the ROWS instead (`mr-1.5`, named by every
         branch in rosterAlertClasses). The expanded row names none, so it ends flush with this
         aside's edge and butts against the splitter — the shape that says it IS the terminal beside
         it. Putting the gutter back here would reinstate the 6px of `bg-deep` that made the row
         read as a card floating near the edge, and the negative margin that used to cancel it
         silently mis-aligned the moment this padding changed. -->
    <aside
      v-if="zoomed && listMode"
      v-show="!officeMode"
      ref="roster"
      data-testid="cockpit"
      class="relative flex min-w-0 shrink-0 grow-0 flex-col gap-[9px] overflow-y-auto bg-deep py-1.5 pr-0 pl-1.5"
      :style="{ flexBasis: `${shownRosterWidth()}px`, '--roster-move-ms': `${ROSTER_MOVE_MS}ms` }"
      @dragover="onRosterDragOver"
      @drop="onRosterDrop"
      @dragleave="onRosterDragLeave"
    >
      <RosterStove v-if="stove.length > 0" :projects="stove" :folded="stoveFolded" @enlarge="enlargeFromRow" @fold="setStoveFolded" />
      <!-- No `tag`, so this renders a fragment and the rows stay direct children of the aside's
           flex column. Its only job is `move-class`: Vue FLIPs a re-ordered list for us, which is
           what makes a drag look like the rows sliding past each other instead of teleporting.
           The duration rides in on a CSS variable because Tailwind generates utilities from the
           literal text it finds, so `duration-[${ms}]` built at runtime would produce no rule —
           the same reason the zoom's FLIP passes `--flip-ms` (cellFlip.ts). -->
      <!-- Folded (#3271): one dot per session, the same order and the same alert rings as the rows.
           Hover names it, a click enlarges it, a right-click opens its row menu — which is also
           where "expand" is, along with the one ⋮ at the top that belongs to no row. -->
      <template v-if="rosterCollapsed">
        <div class="mr-1.5 flex justify-center">
          <CockpitRowMenu
            :can-up="false"
            :can-down="false"
            :reorderable="false"
            :attention="null"
            :parkable="false"
            :parked="false"
            roster="collapsed"
            roster-only
            @roster="(collapsed) => setRosterCollapsed(collapsed, expandedUid)"
          />
        </div>
        <div
          v-for="row in rosterRows"
          :key="row.uid"
          :data-uid="row.uid"
          role="button"
          :tabindex="0"
          data-testid="cockpit-rail-item"
          class="flex h-7 shrink-0 cursor-pointer items-center justify-center rounded-lg border"
          :class="rosterAlertClass(row.status, { expanded: row.uid === expandedUid, blink: rosterBlink, parked: row.parked })"
          :data-tip="railTip(row)"
          :aria-label="t('rowMenu.railItem', { title: row.title, status: railStatus(row) })"
          @click="enlargeFromRow($event, row.uid)"
          @keydown.enter.self.prevent="enlargeFromRow($event, row.uid)"
          @keydown.space.self.prevent="enlargeFromRow($event, row.uid)"
          @contextmenu.prevent="rowMenuAt = { uid: row.uid, point: { top: $event.clientY, left: $event.clientX } }"
        >
          <RosterRailMark :status="row.status" :burner="rowBurner(row)" :still="row.parked" />
          <CockpitRowMenu
            hide-trigger
            :can-up="canMoveCell(cells, row.uid, -1)"
            :can-down="canMoveCell(cells, row.uid, 1)"
            :reorderable="false"
            :attention="attentionAction(row.status, row.markable && slotConnected(row.uid))"
            :parkable="row.parkable"
            :parked="row.parked"
            :at="rowMenuAt?.uid === row.uid ? rowMenuAt.point : null"
            roster="collapsed"
            @roster="(collapsed) => setRosterCollapsed(collapsed, row.uid)"
            @attention="(waiting) => markAttention(row.uid, waiting)"
            @park="(on) => emit('park', row.uid, on)"
            @close="closeRow(row.uid)"
            @dismissed="rowMenuAt = null"
          />
        </div>
      </template>
      <TransitionGroup v-else :move-class="dragUid !== null ? ROSTER_MOVE_CLASS : ROSTER_STILL_CLASS">
        <div
          v-for="row in rosterRows"
          :key="row.uid"
          :data-uid="row.uid"
          role="button"
          :tabindex="0"
          data-testid="cockpit-row"
          :data-tip="oneLineTip(row)"
          class="flex shrink-0 cursor-pointer flex-col gap-1 overflow-hidden rounded-lg border px-2.5 py-2 text-left text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#4a9eff]"
          :class="rosterAlertClass(row.status, { expanded: row.uid === expandedUid, blink: rosterBlink, parked: row.parked })"
          @click="enlargeFromRow($event, row.uid)"
          @keydown.enter.self.prevent="enlargeFromRow($event, row.uid)"
          @keydown.space.self.prevent="enlargeFromRow($event, row.uid)"
          @contextmenu.prevent="rowMenuAt = { uid: row.uid, point: { top: $event.clientY, left: $event.clientX } }"
        >
          <!-- The status + directory line is the row's header: a bar tinted with the directory's
             configured header colour, pulled to the row's top and side edges. Shared with the
             strip thumbnails (CockpitHeader) so both read as the same directory. -->
          <!-- In manual sort the header bar is the drag handle (see onRowDragStart). Not draggable
             otherwise: auto and priority recompute the order themselves. -->
          <CockpitHeader
            class="-mx-2.5 -mt-2"
            :class="[isOneLine(row) ? '-mb-2' : '', reorderable ? 'cursor-grab active:cursor-grabbing' : '']"
            :name="isOneLine(row) ? row.name : null"
            :draggable="reorderable ? 'true' : undefined"
            :status="row.status"
            :in-background="row.inBackground"
            :burner="rowBurner(row)"
            :still="row.parked"
            :quiet="rowQuiet(row)"
            :agent="row.agent"
            :cwd="row.cwd"
            :home="home"
            :header-color="row.headerColor"
            :header-text-color="row.headerTextColor"
            :icon-url="row.iconUrl"
            :collection="row.collection"
            :work-phase="row.workPhase"
            :phase="row.phase"
            @dragstart="reorderable && onRowDragStart($event, row.uid)"
            @dragend="reorderable && commitRosterDrag()"
          >
            <!-- The name other Claude Code sessions message this cell by (#3237): an icon that copies
                 it, at the end of the header bar so the text lines below stay the agent's. -->
            <PeerNameChip :name="row.peerName" />
            <CockpitRowMenu
              :can-up="canMoveCell(cells, row.uid, -1)"
              :can-down="canMoveCell(cells, row.uid, 1)"
              :reorderable="reorderable ?? false"
              :attention="attentionAction(row.status, row.markable && slotConnected(row.uid))"
              :parkable="row.parkable"
              :parked="row.parked"
              :at="rowMenuAt?.uid === row.uid ? rowMenuAt.point : null"
              roster="open"
              @roster="(collapsed) => setRosterCollapsed(collapsed, row.uid)"
              @move="(dir) => emit('move', row.uid, dir)"
              @attention="(waiting) => markAttention(row.uid, waiting)"
              @park="(on) => emit('park', row.uid, on)"
              @close="closeRow(row.uid)"
              @dismissed="rowMenuAt = null"
            />
          </CockpitHeader>
          <template v-if="isOneLine(row)" />
          <span v-else-if="cockpitCompact" data-testid="cockpit-title" class="truncate text-[12px] leading-[1.35]" :data-tip="row.title">{{ row.title }}</span>
          <template v-else>
            <!-- The user's own note, above every line below it: those are what the AGENT said, and the
             memo is the user saying what the cell is FOR (#1084) — the same precedence the cell
             header, the sidebar row and the phone's roster already share via sessionDisplayName.
             Unclamped, alone among these lines, because it needs no guard: normalizeMemo caps a
             memo at one line of 200 code points, where the three below are agent text of no
             bounded length, which is what `cockpitLines` exists for. -->
            <span v-if="row.memo" data-testid="cockpit-memo" class="text-[12px] leading-[1.35]"
              ><b class="mr-1 text-[10px] font-bold text-[#7a8aa0]">memo</b> {{ row.memo }}</span
            >
            <!-- The clamp is a runtime value, so the utility reads a CSS variable each line sets for
             itself — `line-clamp-N` only exists for the literals Tailwind found in the source.
             `title` carries the rest, so a low clamp hides nothing you can't get at. -->
            <span
              v-if="row.summary"
              data-testid="cockpit-line"
              class="line-clamp-[var(--cockpit-lines)] overflow-hidden text-[12px] leading-[1.35]"
              :style="{ '--cockpit-lines': cockpitLines.summary }"
              :data-tip="row.summary"
              ><b class="mr-1 text-[10px] font-bold text-[#7a8aa0]">summary</b> {{ row.summary }}</span
            >
            <span
              data-testid="cockpit-line"
              class="line-clamp-[var(--cockpit-lines)] overflow-hidden text-[12px] leading-[1.35]"
              :style="{ '--cockpit-lines': cockpitLines.prompt }"
              :data-tip="row.prompt || row.fallback || undefined"
              ><b class="mr-1 text-[10px] font-bold text-[#7a8aa0]">prompt</b> {{ row.prompt || row.fallback || "—" }}</span
            >
            <span
              v-if="row.response"
              data-testid="cockpit-line"
              class="line-clamp-[var(--cockpit-lines)] overflow-hidden text-[12px] leading-[1.35] text-dim"
              :style="{ '--cockpit-lines': cockpitLines.response }"
              :data-tip="row.response"
              ><b class="mr-1 text-[10px] font-bold text-[#7a8aa0]">reply</b> {{ row.response }}</span
            >
          </template>
        </div>
      </TransitionGroup>
    </aside>
    <!-- Roster | enlarged cell. Same separator as the file pane's, mirrored: the roster is BEFORE
         it, so the pointer and the arrow keys both move it the other way (#1077). -->
    <div
      v-if="zoomed && listMode && !rosterCollapsed"
      v-show="!officeMode"
      data-testid="roster-splitter"
      class="w-[5px] flex-none cursor-col-resize bg-border hover:bg-accent focus-visible:bg-accent"
      role="separator"
      aria-orientation="vertical"
      :aria-label="t('tips.cell.resizeRosterAria')"
      :aria-valuenow="rosterWidth"
      :aria-valuemin="rosterMin"
      :aria-valuemax="rosterMax"
      :data-tip="t('tips.cell.resizeRoster')"
      tabindex="0"
      @pointerdown.prevent="onRosterSplitterDown"
      @keydown="onRosterSplitterKey"
    />
    <!-- The enlarged cell and its file pane, side by side. A row wrapper rather than two more
         siblings of the stage: the stage is a ROW in list mode (roster | terminal) and a COLUMN
         in strip mode (terminal / filmstrip), so only nesting puts the pane beside the terminal
         in both. With nothing zoomed it holds the pane alone, after the tiles (#3027) — .zoom-main
         stays hidden — and is hidden outright when there is no pane to show. -->
    <div ref="zoomRow" :class="[zoomRowClass, paneFull ? 'pane-full' : '']">
      <!-- Off-screen but still MOUNTED is what keeps xterm measurable (#1125) — and a terminal has
           plenty to focus: its header buttons and xterm's own textarea. Without `inert`, Shift+Tab
           from the pane's first control walks into controls nobody can see. Reported by Codex on
           PR #1333. `inert` takes the subtree out of the tab order and off the accessibility tree
           without touching layout, which is exactly the half we need to keep. -->
      <!-- `|| undefined` rather than the boolean: `inert` is Booleanish to Vue, so `false` reaches
           the DOM as inert="false" — which is an inert element. -->
      <div ref="zoomMain" class="zoom-main" :inert="paneFull || undefined" />
      <template v-if="rightPane">
        <div
          v-if="!paneFull"
          class="w-[5px] flex-none cursor-col-resize bg-border hover:bg-accent focus-visible:bg-accent"
          role="separator"
          aria-orientation="vertical"
          :aria-label="t('tips.cell.resizeSidePaneAria')"
          :aria-valuenow="paneWidth"
          :aria-valuemin="paneMin"
          :aria-valuemax="paneMax"
          :data-tip="t('tips.cell.resizeSidePane')"
          tabindex="0"
          @pointerdown.prevent="onSplitterDown"
          @keydown="onSplitterKey"
        />
        <FilesPane
          v-if="rightPane === 'files'"
          ref="filesPane"
          :cwd="paneCwd"
          :host="paneHost"
          :initial-state="paneState"
          :canvas-target="paneCellUid !== null"
          :view-mode-session="paneCellSessionId"
          :insert-target="paneCellTakesInput"
          :insert-target-cwd="paneCellCwd"
          :stories-roots="storiesRoots"
          :style="{ flex: `0 0 ${paneWidth}px` }"
          class="border-l border-border bg-deep"
          @closing="closeFilesOnceSaved"
          @insert-text="insertIntoPaneCell"
          @open-canvas="openPaneCellCanvas"
        >
          <!-- Which directory the tree is actually rooted at. It normally follows the enlarged
               cell, but declining a re-root leaves it behind — and then this is the only thing
               that says so. -->
          <template #strip>
            <ReplyFilesStrip :session-id="replyStripSessionId" :agent="paneCellAgent" :status="paneCellStatus" @open="openReplyFile" @shown="onStripShown" />
          </template>
          <template #title>
            <HostMark v-if="paneHost" :host="paneHost" />
            <span class="truncate font-mono text-[11px] text-muted" :data-tip="paneCwd ?? ''">{{ formatCwd(paneCwd, paneHost ? null : home) }}</span>
          </template>
        </FilesPane>
        <!-- Canvas and Tools follow the pane cell's SESSION, not its directory, and neither
             holds an unsaved buffer — so unlike the files pane they re-root unconditionally and
             need none of its decline-a-re-root machinery. -->
        <!-- Keyed by host: both follow the session id alone, and a remote cell can carry a local
             one's id (#4157), so a move between the two must start them again. -->
        <GuiPanel
          v-else-if="rightPane === 'canvas'"
          :key="`canvas:${paneCellHost ?? ''}`"
          :session-id="paneCellSessionOnHost"
          :cwd="paneCellCwd"
          :host="paneCellHost"
          :send-text-message="sendToPaneCell"
          :draft-text-message="paneCellTakesInput ? draftToPaneCell : undefined"
          :unavailable="canvasUnavailable"
          :expanded="paneFull"
          :style="{ flex: paneFull ? '1 1 0%' : `0 0 ${paneWidth}px` }"
          @toggle-expand="togglePaneExpanded"
          @close="setRightPane(null, paneUid)"
          @app-opened="adoptStoredCard"
        />
        <ToolsPane
          v-else-if="rightPane === 'tools'"
          :key="`tools:${paneCellHost ?? ''}`"
          :session-id="paneCellSessionOnHost"
          :host="paneCellHost"
          :expanded="paneFull"
          :style="rightPaneStyle(paneFull, paneWidth)"
          class="border-l border-border"
          @toggle-expand="togglePaneExpanded"
          @close="setRightPane(null, paneUid)"
        />
        <!-- What this session was ASKED for, against the tools pane's what it then ran. Follows
             the pane cell's session like those two, and needs its AGENT as well: the prompts
             live in claude's own history file or in codex's rollout, and only the cell knows
             which (#1748). -->
        <PromptsPane
          v-else-if="rightPane === 'prompts'"
          :session-id="paneCellSessionOnHost"
          :cwd="paneCellCwd"
          :host="paneCellHost"
          :agent="paneCellAgent"
          :expanded="paneFull"
          :style="rightPaneStyle(paneFull, paneWidth)"
          class="border-l border-border"
          @toggle-expand="togglePaneExpanded"
          @close="setRightPane(null, paneUid)"
        />
        <!-- The conversation itself — what the prompts and tools panes each show one half of.
             Follows the pane cell's session like they do, and needs no AGENT: the reader asks
             each agent's log whether it HAS a file for this session rather than being told which to
             open, because a restarted claude cell reports its agent as `shell`
             (server/session/transcript/transcript-view-read.ts). -->
        <TranscriptPane
          v-else-if="rightPane === 'transcript'"
          ref="transcriptPane"
          :session-id="paneCellSessionOnHost"
          :cwd="paneCellCwd"
          :host="paneCellHost"
          :agent="paneCellAgent"
          :expanded="paneFull"
          :style="rightPaneStyle(paneFull, paneWidth)"
          class="border-l border-border"
          @toggle-expand="togglePaneExpanded"
          @close="setRightPane(null, paneUid)"
        />
        <!-- Scoped by the CELL's directory, not by a picker: a Project is a directory, and the
             cell already names one. -->
        <CollectionsPane
          v-else-if="rightPane === 'collections'"
          :cwd="paneCellCwd"
          :expanded="paneFull"
          :style="rightPaneStyle(paneFull, paneWidth)"
          class="border-l border-border"
          @toggle-expand="togglePaneExpanded"
          @close="setRightPane(null, paneUid)"
        />
        <!-- The buttons of a live AskUserQuestion dialog (#1679). Opens itself when the question
             arrives; the terminal underneath keeps showing the real dialog either way. -->
        <QuestionPane
          v-else-if="rightPane === 'question'"
          :event="expandedQuestion"
          :failure="failureShown"
          :expanded="paneFull"
          :style="rightPaneStyle(paneFull, paneWidth)"
          @answer="answerQuestion"
          @say="sayInsteadOfChoosing"
          @toggle-expand="togglePaneExpanded"
          @close="dismissQuestionPane"
        />
      </template>
      <!-- Over the cell, not in the right pane's one slot: opening an item's file puts the Files pane
           there, and the checklist has to stay beside it to be marked (#3022). -->
      <CheckCard
        v-if="zoomed && expandedCheck"
        class="absolute right-3 bottom-3 z-30 max-h-[70%]"
        :check="expandedCheck"
        @open="(item) => item.target && expandedCheck && showInFilesPane(item.target, expandedCheck.cwd)"
        @send="sendCheck"
        @close="dismissExpandedCheck"
      />
    </div>
    <!-- Enlarged cell / thumbnail strip. The stage is a COLUMN in strip mode, so this separator
         is the horizontal one — dragged up and down, and driven by Up/Down rather than Left/Right. -->
    <div
      v-if="zoomed && !listMode"
      data-testid="strip-splitter"
      class="h-[5px] flex-none cursor-row-resize bg-border hover:bg-accent focus-visible:bg-accent"
      role="separator"
      aria-orientation="horizontal"
      :aria-label="t('tips.cell.resizeStripAria')"
      :aria-valuenow="stripHeight"
      :aria-valuemin="stripMin"
      :aria-valuemax="stripMax"
      :data-tip="t('tips.cell.resizeStrip')"
      tabindex="0"
      @pointerdown.prevent="onStripSplitterDown"
      @keydown="onStripSplitterKey"
    />
    <!-- In strip mode the grid IS the thumbnail strip, and its height is the user's (#1077). The
         stylesheet's `flex: 0 0 150px` stays as the default; an inline basis outranks it, and is
         bound only in that mode so it cannot reach the tiled grid or list mode's off-screen one. -->
    <div class="grid min-w-0" :style="[gridStyle, zoomed && !listMode ? { flexBasis: `${stripHeight}px` } : {}]">
      <!-- Two places a cell can be shown somewhere else, and the collection pane wins while it is
           open — it is an overlay ON TOP of the grid, so the zoom underneath is not on screen
           (#2001). Same mechanism either way: the cell is MOVED, never re-created, so its socket,
           its xterm and its scrollback carry across untouched. -->
      <!-- Keyed by WHERE it is going, not only by which cell it is. A `<Teleport>` that changes
           target while it is DISABLED keeps the old one, and re-enabling it later moves the cell
           into that stale node — it leaves the document and nothing brings it back (enlarging a
           chat's cell after visiting a collection lost the terminal, PR #2002). Re-keying gives the
           pane trip its own teleport; the zoom keeps the same one, so its FLIP animation still has
           the elements it measured. The cell's TERMINAL survives the remount either way: its slot
           is durable, so `attach` re-parents the same xterm rather than reconnecting. -->
      <Teleport
        v-for="cell in cells"
        :key="teleportKey(cell.uid, placementOf(cell))"
        :to="paneTargetFor(cell) ?? zoomMain"
        :disabled="placementOf(cell) === 'tile'"
      >
        <CommandCell
          v-if="cell.command"
          :cell-id="cell.id"
          v-bind="gridCellProps(cell)"
          :command="cell.command"
          :remote-host="cell.remoteHost ?? null"
          v-on="gridCellEvents(cell)"
        />
        <LauncherCell
          v-else-if="cell.launcher"
          :uid="cell.uid"
          :cell-id="cell.id"
          v-bind="gridCellProps(cell)"
          :launcher="cell.launcher"
          :session="cell.session"
          :opened="!!cell.opened"
          :cwd="cell.cwd"
          :remote-host="cell.remoteHost ?? null"
          v-on="gridCellEvents(cell)"
          @session="(id) => emit('session', cell.uid, id)"
        />
        <TerminalCell
          v-else
          :ref="(instance) => rememberCloser(cell.uid, instance)"
          :uid="cell.uid"
          :cell-id="cell.id"
          v-bind="gridCellProps(cell)"
          :reply-files-mark="cell.uid === expandedUid ? expandedReplyMark : 0"
          :initial-session-id="cell.session"
          :opened="!!cell.opened"
          :initial-cwd="cell.cwd"
          :initial-agent="cell.agent"
          :initial-custom-agent="cell.customAgent"
          :initial-account="cell.account"
          :remote-host="cell.remoteHost ?? null"
          :initial-launch-choice="cell.launchChoice"
          :auto-start="cell.autoStart === true"
          :presets="presets"
          :config-unavailable="configUnavailable === true"
          :launchers="launchers"
          :custom-agents="customAgents ?? []"
          :accounts="accounts ?? []"
          :open-session-ids="openSessionIds"
          :open-cwds="openCwds"
          :parked="cell.parked === true"
          v-on="gridCellEvents(cell)"
          @park="(on) => emit('park', cell.uid, on)"
          @session="(id) => emit('session', cell.uid, id)"
          @agent="(a) => emit('agent', cell.uid, a)"
          @cwd="(c) => emit('cwd', cell.uid, c)"
          @record-cwd="(c) => emit('record-cwd', c)"
          @remove-preset="(path) => emit('remove-preset', path)"
          @retry-config="emit('retry-config')"
          @canvas="openCanvasFor(cell.uid)"
          @run="(cmd) => emit('run', cell.uid, cmd)"
          @run-spare="(cmd) => emit('runSpare', cell.uid, cmd)"
          @launch="(pick) => emit('launch', cell.uid, pick)"
        />
      </Teleport>
    </div>
  </div>
</template>

<!-- The one <style> block left in the app, and a deliberate exception to CLAUDE.md's
     "utilities only" rule. Both escapes the rule offers were measured and rejected:

     * The THEME route does not work here. `cell-in` / `strip-in` are referenced from the
       descendant selectors below, not from an `animate-*` utility on an element — and Tailwind
       drops an `@theme` keyframes block that no utility mentions (verified: an unused one emits
       nothing at all). Moving them there would silently stop the FLIP cross-fade, with no error
       and no failing test.
     * The GLOBAL-STYLESHEET route needs renames to be safe. `.grid` and `.stage` are generic
       enough that `.grid` already exists in three other components, so lifting these out of
       scope invites collisions.

     What is actually being expressed is the grid's layout state machine — three modes (tiled /
     zoomed+roster / zoomed+strip) applied to `.grid > *`, which are the Teleport-ed cell
     components. This component does not own their markup, so making these utilities would mean
     handing grid-layout state to CommandCell, LauncherCell and TerminalCell individually.

     The off-screen box in list mode (`left: -99999px` at a real 900x600) is load-bearing, not
     cosmetic: it keeps the non-expanded cells mounted with a measurable size so xterm never fits
     itself to zero. See #1125. -->
<style scoped>
.stage {
  height: 100%;
  width: 100%;
  display: flex;
  flex-direction: column;
  min-height: 0;
  min-width: 0;
  background: var(--bg-deep);
}

.grid {
  flex: 1;
  min-height: 0;
  display: grid;
  padding: 6px;
  box-sizing: border-box;
}

/* The focused cell grows via `transform: scale` (see `.focused`). That growth is a fraction
   of the cell's size, which for a wide/tall edge cell can push its edge past the viewport's
   `overflow:hidden` and clip the outermost characters. Inset the tiled grid by an amount that
   tracks the cell size on each axis — % of width horizontally, vh vertically — so the reserved
   room matches the scale at any window size and the zoom always stays on screen. (Scoped to the
   non-zoomed grid so the zoomed filmstrip keeps its own padding.) */
.stage:not(.zoomed) .grid {
  padding: calc(6px + 1.5vh) calc(6px + 1.6%);
}

/* Inert until a cell is zoomed. */
.zoom-main {
  display: none;
}

.zoom-main > * {
  flex: 1;
  min-width: 0;
  min-height: 0;
}

.stage.zoomed .zoom-main {
  display: flex;
  flex: 1;
  min-height: 0;
  min-width: 0;
}

/* List mode: text roster on the left, the expanded terminal on the right. */
.stage.zoomed.listmode {
  flex-direction: row;
}

.stage.zoomed.listmode .zoom-main {
  padding: 6px 6px 6px 0;
}

/* Keep the non-expanded cells mounted (connections + metadata stay live) but OFF the visible
   layout. A real off-screen box means xterm never fits to zero. */
.stage.zoomed.listmode .grid {
  position: absolute;
  left: -99999px;
  top: 0;
  width: 900px;
  height: 600px;
  display: block;
  overflow: hidden;
  padding: 0;
}

.stage.zoomed.listmode .grid > * {
  width: 900px;
  height: 600px;
}

/* Strip mode (toggle): the original filmstrip — expanded terminal on top, thumbnails below. */
.stage.zoomed:not(.listmode) {
  flex-direction: column;
}

.stage.zoomed:not(.listmode) .zoom-main {
  padding: 6px 6px 0;
}

/* Canvas taken full-width: it covers the terminal, and only the terminal. The row it is in is
   nested inside the stage, so BOTH zoomed modes reach this — in strip mode the filmstrip below
   and in list mode the roster to the left are outside the row and stay exactly where they were.
   The terminal is parked OFF-SCREEN at a real size rather than `display: none`, for the same
   reason list mode parks the tiled grid there (#1125): a hidden xterm fits itself to zero and
   comes back reflowed. Selector carries four classes so it outranks both modes' padding above,
   whatever the source order. */
.stage.zoomed .zoom-row.pane-full .zoom-main {
  position: absolute;
  left: -99999px;
  top: 0;
  width: 900px;
  height: 600px;
  flex: none;
  padding: 0;
}

.stage.zoomed:not(.listmode) .grid {
  flex: 0 0 150px;
  display: flex;
  gap: 6px;
  overflow-x: auto;
  overflow-y: hidden;
}

.stage.zoomed:not(.listmode) .grid > * {
  flex: 0 0 260px;
  height: 100%;
  min-width: 0;
}

/* The keyboard-focused cell lifts and grows slightly, in place — tiled grid only, so it never
   applies to a filmstrip thumbnail (.stage.zoomed) or a cell mid-FLIP. The transform doesn't change
   the cell's layout size, so xterm isn't refit and the PTY isn't resized.
   What grows is the FRAME: the cell's content (CELL_INNER) cancels this scale out about the same
   centre, because the terminal is a canvas and scaling a canvas resamples it (#965). The factor is
   a token for that reason — a literal here would silently stop matching the inverse. */
.stage:not(.zoomed) .grid > *:not(.flipping) {
  transition:
    transform 140ms ease,
    box-shadow 140ms ease;
}

.stage:not(.zoomed) .grid > .focused {
  transform: scale(var(--focus-zoom));
  z-index: 5;
  box-shadow: 0 8px 30px rgba(0, 0, 0, 0.5);
}

@media (prefers-reduced-motion: reduce) {
  .stage:not(.zoomed) .grid > *:not(.flipping) {
    transition: none;
  }
}

/* A second click landing mid-flight would measure a transformed cell and flip from the
   wrong rect, so the stage stays inert until the cell lands. */
.stage.flipping {
  pointer-events: none;
}

/* Restoring shrinks the cell from the overlay's rect back into its grid slot, so it
   starts out overflowing its siblings — it has to paint above them the whole way. */
.stage.flipping .flipping {
  z-index: 1;
}

/* Cells present in both layouts fly (they carry `.flipping`); the ones left here are the
   other tabs' cells, which appear in (or vanish from) the filmstrip with no counterpart to
   fly from, so they cross-fade instead. */
.stage.flipping .grid > *:not(.flipping) {
  animation: cell-in var(--flip-ms) var(--flip-ease);
}

.stage.flipping.zoomed .grid > *:not(.flipping) {
  animation-name: strip-in;
}

@keyframes cell-in {
  from {
    opacity: 0;
  }
}

@keyframes strip-in {
  from {
    opacity: 0;
    transform: translateY(8px);
  }
}
</style>
