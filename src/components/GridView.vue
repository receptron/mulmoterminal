<script setup lang="ts">
import { ref, reactive, computed, watch, onMounted, onBeforeUnmount, nextTick } from "vue";
import TerminalGrid from "./TerminalGrid.vue";
import AppSettingsModal from "./AppSettingsModal.vue";
import LaunchPanel from "./LaunchPanel.vue";
import { placeUnplacedRow, unplacedRows } from "./placeUnplacedRow";
import { useGridSaves } from "../composables/useGridSaves";
import { loadGridState } from "../composables/gridLayoutMirror";
import { openedNow } from "./cellOpening";
import { cellForAgent, cellForPanelResume, cellForPanelStart, cellForRemoteResume, cellForRemoteStart, type PanelResume, type PanelStart } from "./launchCell";
import type { RemoteResume, RemoteStart } from "./remoteLaunch";
import AppToolbar from "./AppToolbar.vue";
import OfficeDocumentTabs from "./OfficeDocumentTabs.vue";
import GridPageTabs from "./GridPageTabs.vue";
import GuideLinks from "./GuideLinks.vue";
import { startCollectionChat } from "../composables/useChatLauncher";
import { skillSeed } from "./skillSeed";
import { rosterRow, type RosterLookups, type RowChrome } from "./rosterRow";
import { markUnreadSlot } from "./markUnreadKey";
import type { BundledSkillName } from "../../common/bundledSkills";
import {
  setSession,
  setCwd,
  setCellAgent,
  setCellParked,
  closeCell,
  toggleExpand,
  runCommand,
  runScriptInNewCell,
  insertCellAfter,
  openedByUser,
  revealCell,
  shellCell,
  isOccupied,
  sessionCell,
  launchInCell,
  setSortMode,
  moveCell,
  moveCellBefore,
  moveZoom,
  toggleZoom,
  nextAttention,
  nextAttentionUid,
  countByStatus,
  zoomedUid,
  runningCount,
  type GridState,
  type SortMode,
  MAX_TERMINALS,
  type NewCell,
} from "./gridTabs";
import { cellSlotKey, uidOfSlotKey } from "./cellSlotKey";
import type { AttentionStatus } from "./attentionStatus";
import { collectionTerminalClaim, publishGridSessions } from "../composables/collectionTerminalClaim";
import { cellsToDisplay } from "./displayCells";
import { terminalMove, type GridShortcut } from "../composables/gridShortcut";
import { useGridKeys } from "../composables/useGridKeys";
import { closeSettings, settingsOpen } from "../composables/settingsOpener";
import { gridDeepLinkOf } from "./gridDeepLink";
import { useGridJumps } from "../composables/useGridJumps";
import { usePaletteTerminals } from "../composables/usePaletteTerminals";
import { usePaletteGridView } from "../composables/usePaletteGridView";
import { useGridPaging } from "../composables/useGridPaging";
import PrefixKeyHint from "./PrefixKeyHint.vue";
import FocusModeNotice from "./FocusModeNotice.vue";
import { useCaptureKeydown } from "../composables/useCaptureKeydown";
import { getActiveKeymap } from "../composables/activeKeymap";
import { preferredLaunchDir } from "./launchDir";
import * as conn from "../composables/useTerminalConnections";
import { latestRequests, rosterCellsKey, staleCacheKeys } from "./rosterCache";
import type { RunCommand } from "./runCommand";
import { recordClosedCellOf } from "../composables/useRecentlyClosed";
import { becameCiFailing, EMPTY_SESSION_META, isPrPhase, mergeSessionMeta, type PrPhase, type SessionMetaView } from "./rosterPhase";
import { notifySound } from "../composables/notifySound";
import { registerNewTerminalHandler, type NewTerminalRequest } from "../composables/useNewTerminal";
import { useOfficeCell } from "../composables/useOfficeCell";
import { isGridScreen, OFFICE_ROUTE, officeMode } from "../composables/officeMode";
import { isGridCellShortcut } from "../../common/headerActions";
import { registerSpawnedChatHandler, type SpawnedChatRequest } from "../composables/useSpawnedChat";
import { usePendingScript } from "../composables/usePendingScript";
import { reportActiveTerminals } from "../composables/useUnloadGuard";
import { useAppConfig } from "../composables/useAppConfig";
import { useGridOrder } from "../composables/useGridOrder";
import { fetchDirConfig, invalidateDirConfig } from "../composables/useDirConfig";
import { asTerminalAgent } from "../../common/sessionAgent";
import { router } from "../router";
import { usePubSub } from "../composables/usePubSub";
import { useCellCloseNotice } from "../composables/useCellCloseNotice";
import { useSortReorderFocus } from "../composables/useSortReorderFocus";
import { useRevealOnPaneCommand } from "../composables/useRevealOnPaneCommand";
import type { AgentReport } from "./gridCell";
import type { LaunchPick } from "./launchers";
import { isRecord } from "../../common/isRecord";
import { isDrawnResult } from "../utils/drawnResult";
import { fetchWithTimeout, SLOW_COMMAND_TIMEOUT_MS } from "../utils/fetchWithTimeout";
import { isFilesPaneAction } from "./filesPaneActions";
import { actionAllowedOn, activityKeyOf, drawChannelOf, isRemoteHost, sessionDetailPath } from "./remoteCell";
import { reopenInPlace } from "./reopenInPlace";
import { localCellOf, localOpenCwds, localSessionIds } from "./localSessionCell";

// The multi-terminal grid view, shown at /terminals. Leaving the grid is just a
// route push from the shared toolbar (Chat / Collections / a favorite), so there's
// no exit emit — App.vue renders this only while route.name === "terminals".

// One flat list of terminal cells; tabs are just pages (9 each) over it. Closing a
// cell reflows the list so terminals flow across page boundaries. Only the active
// page is mounted — other pages' terminals live on as background PTYs and
// reconnect when their page is shown again.
// The ACTUAL route. The grid now stays mounted under a full-screen overlay, so "is the grid
// mounted" and "is the grid what the user is looking at" have come apart — several things below
// need the second question (Codex, PR #1193).
//
// The router singleton rather than useRoute(): this component is mounted without the plugin in its
// own specs, and overlayOrigin reads the same singleton for the same reason.
// The grid is the screen in front as the terminals and as the office alike (officeMode.ts).
const onTerminalsRoute = () => isGridScreen(router.currentRoute.value.name);

const state = ref<GridState>(loadGridState());
const gridSaves = useGridSaves(state);

// Feed the tab-close guard: warn on close/reload while any cell runs a session or
// command (counts every page, not just the mounted one).
watch(
  () => runningCount(state.value.cells),
  (n) => reportActiveTerminals("grid", n),
  { immediate: true },
);

// Nothing has been launched yet (only the entry launch cell) — show the newcomer a
// pointer to the guide, cleared the moment any terminal starts.
const noRunningTerminals = computed(() => runningCount(state.value.cells) === 0);

// The cells this server can be asked about; a remote cell's session and cwd belong to another machine (remoteCell.ts).
const localCells = computed(() => state.value.cells.filter((c) => !isRemoteHost(c.remoteHost)));
const statusByUid = reactive<Record<number, AttentionStatus>>({});
const onStatus = (uid: number, s: AttentionStatus) => (statusByUid[uid] = s);
// Which cell the cursor is in, reported up from the grid. Un-zoomed this is the only notion of
// "the terminal I am on", so the keyboard shortcuts rotate from it.
const focusedCellUid = ref<number | null>(null);
// The cell order, and every cell's status it is computed from (useGridOrder.ts).
const { statusForSort, inBackground, orderedCells, reorderable, orderOf } = useGridOrder(state, localCells, statusByUid);
// At-a-glance tally across ALL pages, for the toolbar summary.
const statusCounts = computed(() => countByStatus(state.value.cells, statusForSort.value));
// That order as bare uids — what every transform taking "the on-screen order" wants. The FULL list,
// never `displayCells`, which un-zoomed is only the current page.
const orderUids = computed(() => orderedCells.value.map((c) => c.uid));
// Links into the grid so far. What a sweep asked for before the last one is not placed: it would put other
// cells in front of the linked one. Those sessions stay marked, for the next visit or the next push.
let linksFollowed = 0;
const jumps = useGridJumps(state, focusedCellUid, () => orderUids.value, {
  followed: () => (linksFollowed += 1),
  place: (session, wanted) => nextTick(() => placeLinkedSession(session, wanted)),
});
const expandedUid = computed(() => zoomedUid(state.value));
// The page on screen, the whole list while zoomed, plus whatever the collection pane claimed —
// a cell that is not rendered cannot be teleported into it (displayCells.ts, #2001).
const displayCells = computed(() => cellsToDisplay(orderedCells.value, state.value.page, expandedUid.value !== null, collectionTerminalClaim.value?.sessionId));
// What the grid holds, for the collection pane: a chat filed under a collection whose cell is gone
// has nothing to be shown IN, and the pane borrows cells rather than owning terminals (#2001).
watch(() => localSessionIds(state.value.cells), publishGridSessions, { immediate: true });

// The zoomed grid's cockpit roster: a text row per cell — status + dir + the user's memo +
// AI summary + current prompt + the agent's latest reply — so many parallel agents can be
// supervised past the 9-thumbnail grid, and the enlarged terminal is switched by picking a row.
// Keyed by `activityKeyOf`, not the bare id: a remote cell can carry a local session's id (#4157).
const sessionMeta = reactive(new Map<string, SessionMetaView>());
// Single source of truth for the roster's prompt / summary / reply: each cell's on-disk
// transcript, read via GET /api/session/:id (always current, and works for sessions this
// MulmoTerminal doesn't manage — a plain `claude` you resumed emits nothing over pub/sub).
// Seed on appearance, then poll while the roster is on screen. Merge, never overwrite: a
// fetch that can't find the transcript (absent/mismatched cwd) returns nulls that must not
// wipe a value already shown. (The status badge is separate — it rides `statusForSort`.)
// The roster polls every few seconds, so a slow answer can still be in flight when the next
// one goes out. Only the newest may be applied: an older one describes a moment already
// overtaken, and its fields would put back what the newer answer replaced (#620).
const metaRequests = latestRequests();
async function seedMeta(cell: GridState["cells"][number]) {
  const key = activityKeyOf(cell);
  if (key === null || !cell.session) return;
  const seed = metaRequests.begin(key);
  try {
    // The agent names the LOG the row's prompt and reply are read from, not just the badges
    // (#2121): a codex cell's are in its rollout, and a request that omits this is answered from
    // claude's transcript — where that session has no file, so both lines read empty.
    const res = await fetchWithTimeout(sessionDetailPath(cell.session, asTerminalAgent(cell.agent), cell.cwd, cell.remoteHost));
    if (!res.ok || !metaRequests.isLatest(key, seed)) return;
    const d: unknown = await res.json();
    if (!metaRequests.isLatest(key, seed)) return;
    sessionMeta.set(key, mergeSessionMeta(sessionMeta.get(key) ?? EMPTY_SESSION_META, isRecord(d) ? d : {}));
  } catch {
    // best-effort — the next poll retries
  }
}
// `asTerminalAgent`, not `cell.agent`: the field is absent for claude (the default is stored as the
// absence of the key) and equally absent on a launcher cell, which is not an agent session at all —
// both mean claude to this route, which is what they were already getting.
// A remote cell's detail comes through the gateway (#3506), so every cell is asked about here.
const refreshAllMeta = () => state.value.cells.forEach((c) => void seedMeta(c));
// The PR workflow phase per directory (GET /api/pr-phase), shown in the roster beside the
// agent status. Keyed by cwd, not session — the phase is the branch's, so cells sharing a dir
// share one fetch. Best-effort and cached server-side, so the roster poll can re-fetch cheaply.
const phaseByCwd = reactive(new Map<string, PrPhase>());
const phaseRequests = latestRequests();
async function seedPhase(cwd: string) {
  const seed = phaseRequests.begin(cwd);
  try {
    const res = await fetchWithTimeout(`/api/pr-phase?cwd=${encodeURIComponent(cwd)}`, undefined, SLOW_COMMAND_TIMEOUT_MS);
    if (!res.ok || !phaseRequests.isLatest(cwd, seed)) return;
    const d: unknown = await res.json();
    if (!phaseRequests.isLatest(cwd, seed)) return;
    const phase = isRecord(d) ? d.phase : undefined;
    if (isPrPhase(phase)) {
      // Before the set, so the previous value is still the one to compare against.
      if (becameCiFailing(phaseByCwd.get(cwd), phase)) notifySound("pr-ci-failed", cwd);
      phaseByCwd.set(cwd, phase);
    }
  } catch {
    // best-effort — the next poll retries
  }
}
// Drop what no cell asks for any more, so a day of relaunching cells doesn't leave an entry
// behind for every session the grid ever showed.
// The directory chrome each roster row is tinted with — its configured header colour, so
// a row reads as the same directory as its terminal's header. Keyed by cwd (the config is
// the directory's, like the phase), fetched through the shared dir-config cache.
const chromeByCwd = reactive(new Map<string, RowChrome>());
// A freshness token per cwd, exactly like phaseRequests: two rapid dir-config edits can
// leave fetches resolving out of order, and without this a stale one would overwrite the
// newer colour.
const chromeRequests = latestRequests();
async function seedChrome(cwd: string) {
  const seed = chromeRequests.begin(cwd);
  const config = await fetchDirConfig(cwd);
  if (!chromeRequests.isLatest(cwd, seed)) return; // a newer seed for this cwd already won
  chromeByCwd.set(cwd, { headerColor: config.headerColor, headerTextColor: config.headerTextColor, iconUrl: config.iconUrl });
}
// The directories both per-directory caches describe: this machine's. A remote cell's cwd names a
// directory on its host, so it neither asks for these nor keeps them.
const localCwds = computed(() => new Set(localCells.value.map((c) => c.cwd).filter((c): c is string => c !== null)));
const refreshAllChrome = () => localCwds.value.forEach((cwd) => void seedChrome(cwd));
// A user editing .mulmoterminal.json is announced on the dir-config channel; re-fetch that
// directory's chrome so an open roster recolours without a reload. The unsubscribe is kept
// and called on unmount so a remounted grid doesn't stack duplicate handlers.
const cwdOf = (data: unknown): string | null => (isRecord(data) && typeof data.cwd === "string" ? data.cwd : null);
const unsubscribeDirConfig = usePubSub().subscribe("dir-config", (data) => {
  const cwd = cwdOf(data);
  if (cwd) {
    invalidateDirConfig(cwd);
    if (localCwds.value.has(cwd)) void seedChrome(cwd);
  }
});
onBeforeUnmount(unsubscribeDirConfig);

const forgetClosedCells = () => {
  const sessions = new Set(state.value.cells.flatMap((c) => activityKeyOf(c) || []));
  const cwds = localCwds.value;
  staleCacheKeys(sessionMeta.keys(), sessions).forEach((id) => sessionMeta.delete(id));
  staleCacheKeys(phaseByCwd.keys(), cwds).forEach((cwd) => phaseByCwd.delete(cwd));
  staleCacheKeys(chromeByCwd.keys(), cwds).forEach((cwd) => chromeByCwd.delete(cwd));
  metaRequests.retain(sessions);
  phaseRequests.retain(cwds);
  chromeRequests.retain(cwds);
};

// This watch runs whether or not the roster is on screen, and it is what fills sessionMeta,
// so the cleanup has to hang off it too — pruning only on the roster poll leaves the cache
// growing for anyone who never opens the roster.
// Keyed on the cwd as well as the session: a cell that keeps its session and only moves
// directory still retires a phaseByCwd entry, and the roster may be hidden for hours.
watch(
  () => rosterCellsKey(state.value.cells),
  () => {
    forgetClosedCells();
    refreshAllMeta();
  },
  { immediate: true },
);

const refreshAllPhases = () => localCwds.value.forEach((cwd) => void seedPhase(cwd));

const refreshRoster = () => {
  forgetClosedCells();
  refreshAllMeta();
  refreshAllPhases();
  refreshAllChrome();
};
const ROSTER_POLL_MS = 4000;
let rosterTimer: ReturnType<typeof setInterval> | null = null;
// The roster is the sole consumer of this poll, and it's shown only while zoomed AND in list
// mode (the grid can be zoomed into the thumbnail strip instead). Poll exactly when it's visible.
const listModeOn = ref(true);
// On the grid's route too: the palette can switch the view from another screen (#2458).
const rosterVisible = () => expandedUid.value !== null && listModeOn.value && !officeMode.value && onTerminalsRoute();
const startPoll = () => {
  if (!rosterVisible() || rosterTimer !== null) return;
  refreshRoster();
  rosterTimer = setInterval(refreshRoster, ROSTER_POLL_MS);
};
const stopPoll = () => {
  if (rosterTimer !== null) clearInterval(rosterTimer);
  rosterTimer = null;
};
const syncPoll = () => (rosterVisible() ? startPoll() : stopPoll());
// immediate: a reload that restores a zoomed grid sets expandedUid up front (no "change"
// to react to), so start here too, or the roster would freeze at its first snapshot.
// The header's view toggle (shown only while zoomed) flips roster / thumbnail strip; the poll
// follows since the roster is its sole consumer.
watch([expandedUid, listModeOn, officeMode], syncPoll, { immediate: true });
const toggleListMode = () => (listModeOn.value = !listModeOn.value);
// Follows the ROUTE, not the lifecycle. The grid is the only view now, so it is mounted for the
// life of the page and never deactivates — but it still goes off screen under a full-screen
// overlay, and polling the roster nobody can see is the same waste the deactivate hook used to
// avoid.
watch(onTerminalsRoute, (onGrid) => (onGrid ? startPoll() : stopPoll()), { immediate: true });
onBeforeUnmount(stopPoll);

// The four maps above, as the lookups one row is assembled from (rosterRow.ts). Each is a
// DIFFERENT key — session, directory, directory, cell — which is why they go in separately rather
// than as one "row state" object.
const rosterLookups = (): RosterLookups => ({
  meta: (key) => sessionMeta.get(key),
  chrome: (cwd) => chromeByCwd.get(cwd),
  phase: (cwd) => phaseByCwd.get(cwd),
  status: (uid) => statusForSort.value[uid],
  inBackground: (uid) => inBackground.value[uid],
});
const listRows = computed(() => {
  const look = rosterLookups();
  return orderedCells.value.map((c) => rosterRow(c, look));
});
// Session ids currently held by cells (across all pages — off-page cells stay
// live as background PTYs). A launcher uses this to warn before resuming a
// session that's already open, since attaching would detach the other cell.
// Resuming reads THIS machine's session lists, so only local cells occupy a session there (#4157).
const openSessionIds = computed(() => localSessionIds(state.value.cells));
const openKeys = computed(() => state.value.cells.flatMap((cell) => activityKeyOf(cell) ?? []));
// Directories on THIS machine that already have a running session (a launched cell), so the
// launcher can flag preset chips whose dir is in use elsewhere.
const openCwds = computed(() => localOpenCwds(state.value.cells));

// The toolbar's `+`. It opens the panel rather than appending an empty cell (#1867): one form, one
// place it appears, whatever the grid is showing. With no cell in view it starts on the default
// workspace — pressing `+` is not a statement about any particular terminal.
//
// An OPEN panel always closes here, whatever it was opened on. A cell's button re-targets when it
// names a different cell, but this one has already flipped its label to "Close the launch panel" —
// so re-targeting on it would do something other than what the button says.
function onAddTerminal() {
  if (launchPanelOpen.value) {
    closeLaunchPanel();
    return;
  }
  toggleLaunchPanel(null); // the cap lives there now, so every entry point shares it
}
const onSession = (uid: number, id: string) => (state.value = setSession(state.value, uid, id));
const onCwd = (uid: number, cwd: string) => (state.value = setCwd(state.value, uid, cwd));
const onAgent = (uid: number, report: AgentReport) => (state.value = setCellAgent(state.value, uid, report.agent, report.customAgent, report.account));
const onPark = (uid: number, parked: boolean) => (state.value = setCellParked(state.value, uid, parked));
// Pass the on-screen order so closing the zoomed cell stays zoomed on its filmstrip
// neighbour (previous, or next when it was the first) instead of collapsing the grid.
//
// The slot goes down WITH the cell. TerminalCell's own close button tears its session down before
// emitting close, but every other way here — the terminal-close shortcut, a launcher cell's close —
// used to drop the cell while its slot kept an open socket: the PTY then read as attached forever
// (never reaped, refused for resume). `slotLive` is what makes the already-torn-down path a no-op
// rather than a second terminate.
const liveSlot = (slot: string | null): boolean => slot !== null && conn.slotLive(slot);
const onClose = (uid: number) => {
  const closing = state.value.cells.find((c) => c.uid === uid);
  const slot = closing ? cellSlotKey(closing.id) : null;
  if (slot !== null && liveSlot(slot)) {
    const session = closing?.session ?? null;
    conn.terminate(slot);
    // Over HTTP as well, like TerminalCell.teardown: the WS `terminate` only reaches the server
    // while the socket it just closed was still open.
    if (session && !isRemoteHost(closing?.remoteHost))
      void fetchWithTimeout(`/api/session/${encodeURIComponent(session)}/terminate`, { method: "POST" }).catch(() => {});
  }
  if (closing) dropCell(closing);
};
// The local half of a close, which the server's cell-close push takes too (#4073): it must not reap,
// because by the time the push lands the id may already be resumed somewhere else.
function dropCell(closing: GridState["cells"][number]): void {
  recordClosedCellOf(closing, sessionMeta.get(activityKeyOf(closing) ?? ""));
  const onScreenOrder = displayCells.value.map((c) => c.uid);
  state.value = closeCell(state.value, closing.uid, onScreenOrder);
}
// Pass the on-screen order so releasing the zoom lands on the page holding the cell that was
// enlarged — including when the user got there by clicking a roster row or filmstrip thumbnail,
// which changes what is zoomed without touching the page.
const onToggleExpand = (uid: number) => (state.value = toggleExpand(state.value, uid, orderUids.value));
// Through the grid, so the enlargement is marked as the pane's and is given back when the pane closes.
function enlargeForPane(uid: number): void {
  if (gridRef.value) gridRef.value.enlargeForPane(uid);
  else onToggleExpand(uid);
}
useRevealOnPaneCommand({ expandedUid, uidOfSession: (id) => localCellOf(state.value.cells, id)?.uid, onTerminalsRoute, enlarge: enlargeForPane });
const onRun = (uid: number, command: RunCommand) => (state.value = runCommand(state.value, uid, command));
// A running cell's header Run menu: launch in a spare cell (next to it) so the session survives.
const onRunSpare = (uid: number, command: RunCommand) => (state.value = runScriptInNewCell(state.value, uid, command));
// The empty cell launcher picked a program — a configured launch command, or the OS default
// shell: turn it into a persistent launcher cell. Its session id arrives later via onSession.
const onLaunch = (uid: number, pick: LaunchPick) => (state.value = launchInCell(state.value, uid, pick.launcher, pick.cwd));
const onMove = (uid: number, dir: -1 | 1) => (state.value = moveCell(state.value, uid, dir));
// A roster row dragged by its header: an arbitrary slot rather than a step (#2126). Same flat list, so the
// tiles re-order with it.
const onMoveBefore = (uid: number, beforeUid: number | null) => (state.value = moveCellBefore(state.value, uid, beforeUid));
const chooseSortMode = (mode: SortMode) => (state.value = setSortMode(state.value, mode));
const { pages, switchTo, stepPage } = useGridPaging(state, displayCells, focusedCellUid);
usePaletteGridView(listModeOn, toggleListMode, () => state.value.sortMode, chooseSortMode, stepPage);

// A script the single view's terminal-header Run menu handed off: run it in a spare
// cell now that the grid (where command cells live) is mounted.
const { takePending } = usePendingScript();
const NO_ORIGIN_UID = -1; // no triggering cell (uids are >= 0) → insertCellAfter appends at the end
onMounted(() => {
  const command = takePending();
  if (command) state.value = runScriptInNewCell(state.value, NO_ORIGIN_UID, command);
});

// The header "new terminal" button ($SHELL) opens a cell next to the one that triggered it.
// Registered for the life of the component: with the single view gone there is no other grid to
// mutate by mistake, and openTerminalAt brings this one on screen itself when an overlay is over
// it (#1193). The queue in useNewTerminal still covers the window before this mounts.
let offNewTerminal: (() => void) | null = null;
// `revealCell` after the insert, not instead of its page: what starts a cell is MOUNTING, and a
// cell mounts only on the page the grid shows. insertCellAfter can only page by the manual index
// — ordering needs the live status and the directory priorities, which only this component has.
// Every caller that places a cell someone is waiting on goes through here for that reason.
// Answers whether the cell was actually placed. `insertCellAfter` returns the state UNCHANGED at
// the cap, so a caller that assumes success closes a form over a launch that never happened — the
// cap can be reached by another terminal between opening the panel and pressing Start, which is
// why checking it once at open time is not enough.
function placeCell(afterUid: number, cell: NewCell, restored = false): boolean {
  if (runningCount(state.value.cells) >= MAX_TERMINALS) return false;
  const uid = state.value.nextUid; // insertCellAfter gives the new cell this one
  const placed = insertCellAfter(state.value, afterUid, restored ? openedNow(cell) : openedByUser(cell));
  showCell(placed, uid);
  return true;
}
/** `next`, on the page that shows the cell `uid`. Stored before it is ordered: the status a sort reads is of the stored cells. */
function showCell(next: GridState, uid: number): void {
  state.value = next;
  const order = orderOf(next).map((c) => c.uid);
  state.value = revealCell(next, uid, order);
}
const openNewTerminal = ({ cwd, afterSlotKey, agent, cell, restored }: NewTerminalRequest) => {
  const after = afterSlotKey === null ? null : uidOfSlotKey(state.value.cells, afterSlotKey);
  placeCell(after ?? NO_ORIGIN_UID, cell ?? cellForAgent(cwd, agent), restored);
};
const detachNewTerminal = () => {
  offNewTerminal?.();
  offNewTerminal = null;
};
onMounted(() => (offNewTerminal = registerNewTerminalHandler(openNewTerminal)));
onBeforeUnmount(detachNewTerminal);

// Server config: the default workspace dir + the auto-recorded dir presets + sound.
const { defaultCwd, storiesRoots, home, presets, configUnavailable, launchers, customAgents, accounts, loadConfig, recordPreset, removePreset, ...config } =
  useAppConfig();
// Module state (the palette opens it on a section, #2450), owned by this view: the modal goes with it.
const showSettings = settingsOpen;
onMounted(config.loadConfigThenPruneMissing);
// Office mode's one cell (officeCell.ts).
// Mounted only there, the document tabs keep no watchers and no rows from before.
const onOfficeChat = computed(() => router.currentRoute.value.name === OFFICE_ROUTE);
useOfficeCell(state, defaultCwd, onClose, () => onOfficeChat.value);
onBeforeUnmount(closeSettings);

// Page Up / Page Down walk the zoom between terminals (#829). Listened for on `window` in the
// CAPTURE phase because xterm binds keydown on its own textarea: capture runs first, so the
// key can be claimed before the terminal turns it into a page-forward escape sequence.
function onShortcutKey(e: KeyboardEvent) {
  keys.onKey(getActiveKeymap(), e);
}

// Whether the grid is what has the keyboard — its keys and the command palette's picks both ask
// (see useGridKeys, which adds the checks about the key itself: a text field, an IME confirmation).
// Only while the grid is what the user is actually LOOKING at. It now stays mounted underneath a
// full-screen overlay, so without this a keystroke aimed at the collection browser or the wiki
// reaches the hidden grid — up to `terminal-close` closing its zoomed cell. CodeMirror is the
// worst of it: its editable surface is contenteditable, which isEditableTarget does not
// exclude, so typing in an editor was reaching the shortcuts (Codex, PR #1193).
// The launch panel is the same kind of thing: while it is open the keyboard is its own. Without
// this a grid shortcut bound to Escape runs its action AND leaves the panel open, because this
// handler is capture-phase and the panel's is not (codex [P2], #1890). Returning without a claim
// rather than swallowing — the event goes on to reach the panel.
function gridHasKeyboard(): boolean {
  return onTerminalsRoute() && !showSettings.value && !launchPanelOpen.value;
}

// Single keys, two-key sequences (#2265) and the command palette's picks (#2266) — see useGridKeys.
const filesPaneOpen = (): boolean => gridRef.value?.filesOpen() ?? false;
const keys = useGridKeys(runShortcut, () => expandedUid.value !== null, gridHasKeyboard, reorderable, filesPaneOpen);
usePaletteTerminals(() => listRows.value, home, jumps, {
  presets,
  defaultCwd,
  openSessionIds,
  openKeys,
  full: () => runningCount(state.value.cells) >= MAX_TERMINALS,
});

// gridShortcutFor has already refused the actions that need a terminal to act ON while
// un-zoomed. The ones that reach here un-zoomed are the ways IN: `terminal-new`, plus
// `zoom-toggle` / `next-attention`, which pick the cell to enlarge themselves.
function runShortcut(shortcut: GridShortcut) {
  // These helpers derive `page` from the index, so the page slice `displayCells` would hand them
  // sends an entry action to page 0 from any other tab, and leaves `next-attention` unable to reach
  // a cell calling from another page even though the toolbar counts those. Hence orderUids.
  const order = orderUids.value;
  const uid = expandedUid.value;
  // Not in NEEDS_A_CURRENT_TERMINAL: un-zoomed it moves the cursor's cell, as mark-unread marks it.
  const move = terminalMove(shortcut, uid ?? focusedCellUid.value);
  if (move) onMove(move.uid, move.dir);
  else if (shortcut === "zoom-next" || shortcut === "zoom-prev") {
    state.value = moveZoom(state.value, order, shortcut === "zoom-next" ? 1 : -1);
  } else if (shortcut === "focus-next" || shortcut === "focus-prev") {
    jumps.moveGridFocus(shortcut === "focus-next" ? 1 : -1);
  } else if (shortcut === "zoom-toggle") {
    const wasZoomed = expandedUid.value;
    state.value = toggleZoom(state.value, order, focusedCellUid.value);
    // Keep the cursor on the same terminal through both directions: enlarging focuses the cell
    // that was selected, collapsing focuses the one that WAS enlarged, so the grid selection is
    // where the user just was instead of wherever focus happened to be before.
    const target = expandedUid.value ?? wasZoomed;
    jumps.focusSoon(target);
  } else if (shortcut === "next-attention") {
    // Focus the terminal it moves to, not just the state. In a plain grid nothing else shows
    // WHICH cell was picked — the focused cell lifts, and the cursor lands where the user is
    // being sent, so the next thing they type goes to the terminal that called them.
    const target = nextAttentionUid(state.value, order, statusForSort.value, focusedCellUid.value);
    state.value = nextAttention(state.value, order, statusForSort.value, focusedCellUid.value);
    jumps.focusSoon(target);
  } else {
    runCellShortcut(shortcut, uid);
  }
}

// The keyboard's twin of the header's check: a remote cell's directory is not one to open a local terminal in.
function newTerminalFrom(origin: number | null) {
  if (actionAllowedOn(state.value.cells, origin, "terminal-new-here")) toggleLaunchPanel(origin);
}
function newShellBeside(uid: number) {
  if (actionAllowedOn(state.value.cells, uid, "terminal-new-adjacent")) state.value = insertCellAfter(state.value, uid, shellCell(adjacentCwd(uid)));
}

// The half that acts on a CELL rather than on the zoom. Its own function so neither grows past
// what a reader can hold — and past what the complexity rule allows.
function runCellShortcut(shortcut: GridShortcut, uid: number | null) {
  if (shortcut === "terminal-new") {
    toggleLaunchPanel(null);
  } else if (shortcut === "mark-unread") {
    // Not in NEEDS_A_CURRENT_TERMINAL: un-zoomed it marks the cursor's cell, where `next-attention` lands.
    const marked = markUnreadSlot(state.value.cells, listRows.value, uid, focusedCellUid.value, (slot) => conn.connView.get(slot)?.status === "connected");
    if (marked) conn.sendAttention(marked.slot, marked.waiting);
  } else if (shortcut === "terminal-new-here") {
    // No `uid !== null` guard, and so not in NEEDS_A_CURRENT_TERMINAL: with the panel over the
    // stage this works in every view mode, and with no cell to read it simply opens on the default
    // workspace instead of doing nothing.
    newTerminalFrom(uid ?? focusedCellUid.value);
  } else if (isGridCellShortcut(shortcut)) {
    // A pane, the timeline, talk, set aside, restart: the grid decides them for one cell, the same
    // way it does for that cell's header button. Un-zoomed they act on the cursor's cell.
    const target = uid ?? focusedCellUid.value;
    if (target !== null) gridRef.value?.runCellAction(shortcut, target);
  } else if (uid === null) {
    return; // everything below acts on one terminal, and there is none to name
  } else if (shortcut === "terminal-new-adjacent") {
    newShellBeside(uid);
  } else if (shortcut === "terminal-close") {
    if (!gridRef.value?.requestClose(uid)) onClose(uid);
  } else if (isFilesPaneAction(shortcut)) {
    // The grid owns the key; the pane that answers it belongs to TerminalGrid, which alone knows
    // what is enlarged, where the pane is rooted, and whether it is up at all.
    void gridRef.value?.runFilesAction(shortcut);
  }
}

// The dir a new adjacent terminal opens in: the one the current terminal is running in, which
// is what "split this terminal" means everywhere else. Falling back through preferredLaunchDir
// rather than straight to defaultCwd keeps this on the SAME rule the launch form uses — it also
// tries the most recent cwd preset, which a cell with no recorded dir would otherwise skip.
const adjacentCwd = (uid: number): string =>
  preferredLaunchDir({ initialCwd: state.value.cells.find((c) => c.uid === uid)?.cwd, presets: presets.value, defaultCwd: defaultCwd.value });

// The launch form, opened OVER the stage instead of as a cell (#1867, see LaunchPanel.vue). One
// entry point for every way of starting something: the toolbar's `+`, and the shortcut that opens
// it on the cell you are looking at.
//
// `origin` is the cell it was opened from, and answers two questions at once — which directory the
// form starts on, and where the cell it creates is placed. Null is the toolbar's `+` with no cell
// in view, which starts on the default workspace and appends.
const launchPanelOrigin = ref<number | null>(null);
const launchPanelOpen = ref(false);
const launchPanelDir = computed(() => (launchPanelOrigin.value === null ? defaultCwd.value : adjacentCwd(launchPanelOrigin.value)));
const closeLaunchPanel = () => (launchPanelOpen.value = false);
// Re-pressing the same control closes it, so `+` and the shortcut are both a toggle — the panel
// covers the right edge of the stage, and a control that can only open it leaves the user hunting
// for the way back. Opening it on a DIFFERENT cell re-targets rather than closing.
function toggleLaunchPanel(origin: number | null) {
  if (launchPanelOpen.value && launchPanelOrigin.value === origin) {
    closeLaunchPanel();
    return;
  }
  // The cap is checked HERE, not at the toolbar: both shortcuts reach the
  // panel too, and `insertCellAfter` returns the state unchanged when it is full — so opening the
  // form at 81 terminals would take a whole launch and then close on nothing.
  if (runningCount(state.value.cells) >= MAX_TERMINALS) return;
  launchPanelOrigin.value = origin;
  launchPanelOpen.value = true;
}

// The four things the form can ask for, each turned into a cell. The form itself is host-agnostic
// (it emits intents and knows nothing about cells); placing one is this component's job, because
// only it can page to the new cell — see placeCell.
// Null is a remote start whose directory the remote could not use; it places nothing either.
const placeFromPanel = (cell: NewCell | null) => {
  // The empty launch cell `ensureEntry` keeps on a fresh grid renders the form and NOTHING else —
  // no header, so no close button. Launching from the panel puts a real cell beside it rather than
  // filling it, which would strand that tile for good. Dropped once the grid has something else.
  //
  // Filling it in place is not the alternative it looks like: `autoStart` runs in TerminalCell's
  // `onMounted` and never as a watcher, so a cell already on screen would take the flag and sit there.
  // An autoStart cell with no directory is the cap bug wearing a different coat: TerminalCell's
  // mount guard is `props.autoStart && !launched && props.initialCwd`, so a falsy cwd leaves a cell
  // that `isOccupied` counts against the cap and that never opens a terminal. Reachable before
  // `/api/config` answers, when `defaultCwd` is still null (codex [P1], #1890). Refused here rather
  // than in each caller: this is the one place every panel launch passes through.
  if (!cell || (cell.autoStart && !cell.cwd)) return;
  const empty = state.value.cells.find((c) => !isOccupied(c));
  // Nothing placed: the grid filled up while the form was open. Leave the panel exactly as the user
  // left it rather than closing over work that produced no terminal.
  if (!placeCell(launchPanelOrigin.value ?? NO_ORIGIN_UID, cell)) return;
  if (empty) state.value = closeCell(state.value, empty.uid);
  closeLaunchPanel();
};
// `dir` stays NULL when there is none: `""` is falsy, so an autoStart cell built from it passes
// `isOccupied` and never starts (TerminalCell guards on `initialCwd`), leaving a tile that only
// looks like a launcher. Null lets the server pick its own default, as the in-cell form did.
const onPanelStart = (start: PanelStart) => placeFromPanel(cellForPanelStart(start, defaultCwd.value));
const onPanelResume = (resume: PanelResume) => placeFromPanel(cellForPanelResume(resume));
const onPanelRun = (command: RunCommand) => placeFromPanel({ session: null, cwd: null, command });
const onPanelLaunch = (pick: LaunchPick) => placeFromPanel({ session: null, cwd: pick.cwd, launcher: pick.launcher });
const onPanelRemoteStart = (start: RemoteStart) => placeFromPanel(cellForRemoteStart(start));
const onPanelRemoteResume = (resume: RemoteResume) => placeFromPanel(cellForRemoteResume(resume));
useCaptureKeydown(onShortcutKey);

// Launch a Settings skill in a new auto-running session and show it as a GRID CELL. The button was
// pressed in the grid's own Settings, so answering it by switching to the single view reads as the
// app losing your place — you came back to a different screen than the one you left.
//
// Spawned first, then adopted: the spawn route is the only way to seed a first turn (a plain claude
// cell has no channel to be handed a prompt). The cell attaches to the session it is given, which
// is the same path a reload takes to reattach.
//
// No `hidden` here any more: it used to mean "don't let useChatLauncher select this in the single
// view", which was a workaround for the switch this now avoids by default. `hidden` keeps its own
// meaning on the server (a real background worker, background-chat.ts) and must not be reused for
// placement.
function launchSkill(skill: BundledSkillName) {
  closeSettings();
  void startCollectionChat(skillSeed(skill, "claude"));
}

// The grid component itself, for the one thing GridView drives that is not cell state: revealing
// a placed chat's Canvas (see placeChat).
const gridRef = ref<InstanceType<typeof TerminalGrid> | null>(null);

// Place a chat the server spawned, or a session it found for the user to reopen (`resumedIn`), as a cell.
// Every programmatically started chat arrives here —
// the collection UI's actions and template cards, custom views, the Settings skill buttons —
// via useChatLauncher's one choke point.
const placeChat = ({ id, agent, canvas, resumedIn }: SpawnedChatRequest): boolean => {
  // Already adopted — by the unplaced sweep below, or by an earlier request for the same session.
  // Two cells for one session fight over its socket: the server supersedes the prior one, so the
  // older cell goes dead while still looking live.
  closeNotice.forget(id);
  const here = localCellOf(state.value.cells, id);
  if (here) {
    const reopened = resumedIn === undefined ? null : reopenInPlace(state.value, here, resumedIn);
    if (reopened) showCell(reopened, state.value.nextUid);
    return true;
  }
  // Seeded with the directory the server spawns these in (CLAUDE_CWD, which /api/config reports as
  // `cwd`); the cell adopts whatever the PTY reports anyway, when the session has one. sessionCell carries the agent, which
  // matters because a spawn follows the Agent Picker's choice.
  const cell = sessionCell(id, resumedIn ?? defaultCwd.value, agent);
  const placed = insertCellAfter(state.value, NO_ORIGIN_UID, resumedIn === undefined ? cell : openedByUser(cell));
  // A full grid (MAX_TERMINALS) drops the cell and insertCellAfter hands the state straight back.
  // Judged by identity AFTER the spawn, not by counting before it: the count can cross the cap
  // while the spawn is in flight, and then the answer taken earlier is wrong.
  //
  // Nothing is lost. A session just spawned waits: the server clears its unplaced mark only when a cell attaches, so the
  // next load with room adopts it. A reopened one has no such mark, and is started again by hand. Reaching the cap at all now takes 81 terminals
  // opened by hand — hidden workers and scheduled tasks never take a cell.
  if (placed === state.value) {
    console.warn(`[grid] full (${MAX_TERMINALS} cells) — session ${id} has no cell`);
    return false;
  }
  // One that is not running connects only when its cell is on screen.
  if (resumedIn === undefined) state.value = placed;
  else showCell(placed, state.value.nextUid);
  // A collection is already waiting in this session's Canvas. The pane exists only beside an
  // ENLARGED cell, so a card in a tiled one is two gestures away and invisible until both are
  // made — which is how a seeded collection reads as a feature that does nothing. Reuses the
  // grid's own reveal (files-buffer flush included) rather than setting the two pieces of state
  // from here. Deliberately NOT done for an unseeded spawn: taking the screen to show an empty
  // pane is worse than leaving the grid as the user arranged it.
  if (canvas) {
    const uid = localCellOf(placed.cells, id)?.uid;
    // After the state renders: the grid has to be showing the cell before it can enlarge it.
    if (uid !== undefined) void nextTick(() => gridRef.value?.openCanvasFor(uid));
  }
  return true;
};
// Sessions the SERVER spawned that no cell has taken — a scheduled task's chat, one the phone
// started, one an agent started from another session. The browser that asks for a chat places it
// itself (placeChat above); this is the other half, for when there was no browser at all.
//
// Asked on ACTIVATE rather than mount: the grid is kept alive across route changes, so mount fires
// once per page load and would miss everything spawned while the user was elsewhere in the app.
// Non-null while a sweep is out: the sessions the server closed meanwhile. Its answer was made before
// those closes, so placing one from it would resume a closed conversation (#4111).
let sweepCloses: Set<string> | null = null;
// A trigger that arrived mid-sweep and has to be answered once this one lands. Deferred, not
// DROPPED: the in-flight response was generated when the fetch was sent, so a session marked after
// that is not in it, and simply refusing the overlapping trigger would leave that session with no
// cell until a later route change or reload — the exact bug this whole path exists to fix (Codex,
// this PR). One flag rather than a count: every sweep asks for the whole list, so N deferred
// triggers and one are the same question.
// Held as the links followed when it came, or null.
let sweepAgain: number | null = null;
async function adoptUnplacedSessions(): Promise<void> {
  // One sweep at a time. The route watcher can fire again before the fetch resolves — leave the
  // grid for an overlay and come straight back — and both runs would read `cells` before either
  // inserted, so both would adopt the same session and give it two cells fighting over one socket.
  // The per-row guard below cannot catch that: it reads state neither call has written yet.
  if (sweepCloses) {
    sweepAgain = linksFollowed;
    return;
  }
  const closedMeanwhile = (sweepCloses = new Set());
  const askedAt = linksFollowed;
  try {
    const rows = await unplacedRows();
    if (askedAt !== linksFollowed) return;
    for (const row of rows) {
      // Already here: the server clears the mark when a cell attaches, but this tab may still be
      // holding a cell whose attach has not landed yet — and adopting twice would give one session
      // two cells fighting over the same socket.
      if (localCellOf(state.value.cells, row.id) || closedMeanwhile.has(row.id)) continue;
      const placed = placeUnplacedRow(state.value, NO_ORIGIN_UID, row, defaultCwd.value);
      // A full grid drops the cell and hands the state straight back. Nothing to fall back to
      // here — this session has been waiting, and it can keep waiting: the mark is only cleared
      // by an attach, so the next load with room adopts it.
      if (placed === state.value) break;
      state.value = placed;
    }
  } catch {
    // Best effort: a grid that cannot ask still works, and the sessions stay marked for next time.
  } finally {
    sweepCloses = null;
    // Whatever came in while this was in flight, asked now that the state it would have raced is
    // written. Not route-guarded again: the trigger passed that check when it ARRIVED, and the
    // grid stays mounted under an overlay anyway — the cell is simply there when the user returns.
    const again = sweepAgain === linksFollowed;
    sweepAgain = null;
    if (again) void adoptUnplacedSessions();
  }
}
let linkedCloses: Set<string> | null = null;
/** Gives the session a link names its cell, and no other session one. Nothing at all once it is not `wanted`: a cell
 *  added late moves a sorted page under the user. The session keeps its mark, for the next visit or push. */
async function placeLinkedSession(session: string, wanted: () => boolean): Promise<void> {
  const closedMeanwhile = (linkedCloses = new Set());
  const row = (await unplacedRows().catch(() => [])).find(({ id }) => id === session);
  if (!row || !wanted() || closedMeanwhile.has(session) || localCellOf(state.value.cells, session)) return;
  state.value = placeUnplacedRow(state.value, NO_ORIGIN_UID, { ...row, reveal: true }, defaultCwd.value);
}
// Driven by the ACTUAL route, not by activation. Since #1193 the grid stays mounted underneath a
// full-screen overlay, so opening PRs or the collection browser and coming back no longer
// deactivates and reactivates it — and a session spawned while the user was in there would sit
// without a cell until they switched to Chat and back, or reloaded (Codex, PR #1193). This fires
// on both: the first mount, and every return to /terminals from an overlay.
watch(
  onTerminalsRoute,
  (onGrid) => {
    // A link brings its one cell to the front, so this arrival places no others.
    const { name, query } = router.currentRoute.value;
    const linked = name === "terminals" && gridDeepLinkOf(query) !== null;
    if (onGrid && !linked) void adoptUnplacedSessions();
  },
  { immediate: true },
);
// ...and the same sweep on the PUSH, for a session spawned while the grid is already on screen:
// the phone's remote chat (index.ts remoteHostSpawnChat), a scheduled task, an agent spawning one
// from another session. The route watcher above only fires when the route CHANGES, so a user
// sitting on the grid — which is where they normally are — saw a live agent nowhere at all until
// they happened to open an overlay and come back, or reloaded.
//
// Only "created". The same channel carries every working/waiting/closed push, so sweeping on all
// of them would refetch many times a turn to learn nothing; the spawn is the one moment a session
// can become unplaced. A create that arrives while the user is elsewhere in the app needs nothing
// extra — the watcher adopts it on the way back.
const isSessionCreated = (data: unknown): boolean => isRecord(data) && data.event === "created";
const { subscribe: subscribeSessions, onReconnect } = usePubSub();
const unsubscribeSessions = subscribeSessions("sessions", (data) => {
  if (isSessionCreated(data) && onTerminalsRoute()) void adoptUnplacedSessions();
});
// pub/sub replays room membership on reconnect but not the events missed while disconnected, so a
// spawn during a dropped socket would never be swept — the same re-sync useSessions does.
const offReconnect = onReconnect(() => {
  if (onTerminalsRoute()) void adoptUnplacedSessions();
});
// The sort guard first: it must see a sort's entrants before a drop on show rewrites the stored ids.
useSortReorderFocus(state, displayCells, focusedCellUid, expandedUid, listModeOn, jumps.pageTurnedByLink);
const closeNotice = useCellCloseNotice(
  { state, ordered: orderedCells, shown: displayCells, reorderable, answered: gridSaves.answered },
  (cell) => gridSaves.dropForClose(cell, dropCell),
  (session) => [sweepCloses, linkedCloses].forEach((closes) => closes?.add(session)),
);
onBeforeUnmount(() => [unsubscribeSessions, offReconnect].forEach((stop) => stop()));

// An agent drew something while NOTHING is enlarged: enlarge that cell and open its Canvas beside
// it, the same reveal the unseen-canvas chip performs on click.
//
// The other half of this lives in TerminalGrid, which handles a drawing that lands on the cell
// ALREADY enlarged. That one deliberately refuses to enlarge a background cell — it would take the
// screen away from the terminal being worked in. On the tiled grid there is no such terminal: every
// cell is a thumbnail, so the drawing is the only thing asking for attention and the answer to a
// tool call has somewhere to be read. This side needs GridView because un-zoomed TerminalGrid is
// handed one page of cells, and a cell on another page can draw too — `toggleExpand` already turns
// the page for it.
//
// Not while the grid is behind a full-screen overlay: the user is somewhere else in the app, so
// nothing here is being read, and rearranging the grid they left would greet them on the way back
// with a zoom they did not ask for. That drawing keeps the chip, which is where it was already.
const drawnUnsubscribes = new Map<string, () => void>();
const { subscribe: subscribeDrawn } = usePubSub();
function stopWatchingDrawing(): void {
  for (const off of drawnUnsubscribes.values()) off();
  drawnUnsubscribes.clear();
}
watch(
  // Keyed by each cell's draw channel, which names its host as well as its session: cells come and
  // go, and a cell gets its session id well after it appears (onSession), so watching the cell list
  // alone would miss the moment a fresh terminal becomes subscribable.
  [expandedUid, () => state.value.cells.map((c) => drawChannelOf(c) ?? "").join(",")],
  () => {
    // While something IS enlarged, TerminalGrid owns this. Nothing to watch for here.
    if (expandedUid.value !== null) return stopWatchingDrawing();
    const live = new Set(state.value.cells.flatMap((c) => drawChannelOf(c) ?? []));
    for (const [channel, off] of drawnUnsubscribes) {
      if (live.has(channel)) continue;
      off();
      drawnUnsubscribes.delete(channel);
    }
    for (const channel of live) {
      if (drawnUnsubscribes.has(channel)) continue;
      drawnUnsubscribes.set(
        channel,
        subscribeDrawn(channel, (data) => {
          // Re-checked at fire time, not just at subscribe time: a zoom or a route change between
          // the two is exactly the state this must not fight.
          if (expandedUid.value !== null || !onTerminalsRoute()) return;
          if (!isDrawnResult(data)) return;
          const uid = state.value.cells.find((cell) => drawChannelOf(cell) === channel)?.uid;
          // Through the grid's own reveal (files-buffer flush included) rather than setting the
          // zoom and the pane from here, as placeChat does above and for the same reason.
          //
          // The same two conditions go along as `stillWanted`, because that flush is a network save
          // this reveal then acts on the far side of: by the time it returns, the user may have
          // zoomed a cell by hand or left for an overlay, and the checks made above would enlarge
          // over the top of it. Nobody clicked, so a reveal that has been overtaken is simply
          // dropped — the unread-canvas chip still reports the drawing. (Codex, this PR.)
          if (uid !== undefined) void gridRef.value?.openCanvasFor(uid, true, () => expandedUid.value === null && onTerminalsRoute());
        }),
      );
    }
  },
  { immediate: true },
);
onBeforeUnmount(stopWatchingDrawing);

// Registered for the life of the component, like the new-terminal opener above and for the same
// reason: this is the only grid there is.
let offSpawnedChat: (() => void) | null = null;
const detachSpawnedChat = () => {
  offSpawnedChat?.();
  offSpawnedChat = null;
};
onMounted(() => (offSpawnedChat = registerSpawnedChatHandler(placeChat)));
onBeforeUnmount(detachSpawnedChat);
</script>

<template>
  <div class="flex flex-col h-screen w-screen overflow-hidden">
    <AppToolbar
      :add-terminal-active="launchPanelOpen"
      :sort-mode="state.sortMode"
      :status-counts="statusCounts"
      :show-view-toggle="expandedUid !== null"
      :list-mode="listModeOn"
      @add-terminal="onAddTerminal"
      @set-sort="chooseSortMode"
      @toggle-view="toggleListMode"
      @settings="showSettings = true"
    />
    <GridPageTabs v-if="pages > 1 && expandedUid === null" :pages="pages" :page="state.page" @switch="switchTo" />
    <OfficeDocumentTabs v-if="onOfficeChat" :statuses="statusForSort" :in-background="inBackground" />
    <TerminalGrid
      ref="gridRef"
      class="flex-1 min-h-0 min-w-0"
      :cells="displayCells"
      :expanded-uid="expandedUid"
      :list-rows="listRows"
      :default-cwd="defaultCwd"
      :stories-roots="storiesRoots"
      :presets="presets"
      :config-unavailable="configUnavailable"
      :launchers="launchers"
      :custom-agents="customAgents"
      :accounts="accounts"
      :home="home"
      :reorderable="reorderable"
      :open-session-ids="openSessionIds"
      :open-cwds="openCwds"
      :list-mode="listModeOn"
      @session="onSession"
      @agent="onAgent"
      @park="onPark"
      @cwd="onCwd"
      @record-cwd="recordPreset"
      @remove-preset="removePreset"
      @retry-config="loadConfig"
      @close="onClose"
      @toggle-expand="onToggleExpand"
      @new-here="toggleLaunchPanel"
      @cell-shortcut="(uid, action) => runCellShortcut(action, uid)"
      @focus-cell="focusedCellUid = $event"
      @run="onRun"
      @run-spare="onRunSpare"
      @launch="onLaunch"
      @move="onMove"
      @move-before="onMoveBefore"
      @status="onStatus"
    />
    <footer v-if="noRunningTerminals" class="flex-none border-t border-border bg-panel px-4 py-2 text-center">
      <GuideLinks />
    </footer>
    <LaunchPanel
      v-if="launchPanelOpen"
      :key="launchPanelOrigin ?? -1"
      :initial-dir="launchPanelDir"
      :default-cwd="defaultCwd"
      :presets="presets"
      :config-unavailable="configUnavailable"
      :launchers="launchers"
      :custom-agents="customAgents"
      :accounts="accounts"
      :open-session-ids="openSessionIds"
      :open-cwds="openCwds"
      @opened="config.pruneMissingPresets"
      @start="onPanelStart"
      @resume="onPanelResume"
      @run="onPanelRun"
      @launch="onPanelLaunch"
      @start-remote="onPanelRemoteStart"
      @resume-remote="onPanelRemoteResume"
      @remove-preset="removePreset"
      @retry-config="loadConfig"
      @close="closeLaunchPanel"
    />
    <AppSettingsModal v-if="showSettings" v-bind="config.settingsDirs.value" @launch-skill="launchSkill" @close="closeSettings" />
    <PrefixKeyHint :pending="keys.pending.value" />
    <FocusModeNotice />
  </div>
</template>
