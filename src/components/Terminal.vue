<script setup lang="ts">
import type { CellCredential } from "../composables/cellCredential";
import type { SessionExit } from "../composables/serverMessage";
import { ref, computed, onMounted, onUnmounted, onActivated, onDeactivated, watch, nextTick } from "vue";
import { type ITheme } from "@xterm/xterm";
import { enlargedMayStillTakeFocus, enlargedMayTakeFocus, tileUidOf } from "../composables/sortEntrantFocus";
import { FLIP_MS, shouldRefocusOnZoomChange } from "./cellFlip";
import { isRemoteServer } from "../composables/remoteServer";
import { terminalManagesAttention, terminalViewActive } from "./terminalViewActive";
import { dragCarriesFiles, dropPlan, dropTextFromUriList, toInsertText } from "./dropPaths";
import { dropUploadErrorMessage, uploadDropBatch, uploadDroppedFile } from "./dropUpload";
import { createImagePasteHandler } from "../composables/usePasteImage";
import { translateUiSentence } from "../utils/translateUi";
import { currentTermTheme, termThemeFor } from "../composables/useTheme";
import { useDirConfig } from "../composables/useDirConfig";
import { dirKeyOf } from "../composables/dirAddress";
import { remoteHeaderEntries } from "./remoteHeaderButtons";
import { useTerminalFontSize } from "../composables/useTerminalFontSize";
import { globalFontFamily } from "../composables/terminalFontFamily";
import { badgeStyleFor } from "./dirBadge";
import { terminalHeaderStyleFor } from "./cellHeaderStyle";
import { useVoiceInput } from "../composables/useVoiceInput";
import { useGitStatus } from "../composables/useGitStatus";
import * as conn from "../composables/useTerminalConnections";
import type { TerminalAgent } from "../../common/sessionAgent";
import RunMenu from "./RunMenu.vue";
import CopyModeBanner from "./CopyModeBanner.vue";
import AppScrollConversationButton from "./AppScrollConversationButton.vue";
import { useCopyModeBanner } from "../composables/useCopyModeBanner";
import { useHeldFlag } from "../composables/heldFlag";
import CpuHeatOverlay from "./CpuHeatOverlay.vue";
import TerminalBackground from "./TerminalBackground.vue";
import SkillMenu from "./SkillMenu.vue";
import MulmoMenu from "./MulmoMenu.vue";
import OutputsMenu from "./OutputsMenu.vue";
import type { AttentionStatus } from "./attentionStatus";
import { buildCanvasCard, seedCanvasCard, storiesRootsFrom } from "../composables/canvasOpenFile";
import { useAppConfig } from "../composables/useAppConfig";
import { skillSeed } from "./skillSeed";
import GitBranchChip from "./GitBranchChip.vue";
import WorktreeEnvChip from "./WorktreeEnvChip.vue";
import { useHeaderButtons, hasPickFileButton, isHeaderFolder, type HeaderButton, type HeaderEntry } from "../composables/useHeaderButtons";
import { usePaletteHeaderEntries } from "../composables/paletteHeaderEntries";
import { dropHintEnglish } from "./dropHint";
import HeaderButtonFolder from "./HeaderButtonFolder.vue";
import HeaderButtonGlyph from "./HeaderButtonGlyph.vue";
import { HEADER_BUTTON_CLASS } from "./headerButtonClasses";
import { useSessionContext } from "../composables/useSessionContext";
import { runHeaderButton } from "../composables/useHeaderAction";
import type { RunCommand } from "./runCommand";
import type { ConfiguredLauncher, LaunchChoice } from "./wsUrl";
import { useI18n } from "vue-i18n";
import { isRemoteHost, onThisMachine, REMOTE_CELL_DECLINE_EN } from "./remoteCell";

const { t } = useI18n();

// `null` => start a fresh session; otherwise resume the given session id.
// `connectKey` increments on every user action so re-selecting the same
// session (or starting another fresh one) still forces a reconnect.
// `devTerminal` runs claude as a plain dev terminal (the grid): no GUI plugin MCP of
// ours, so its GUI tools come from whatever the directory registered. Default (false,
// the single view) attaches the in-process GUI MCP on one all-tools url. The user's
// (~/.claude.json) + project's (.mcp.json) MCP servers load in both.
// `command` switches the terminal to a plain shell command (the grid's Run menu):
// it connects to /ws/run with the script index instead of resuming a Claude
// session, and never auto-reconnects (the ephemeral process can't be resumed).
// `runMenu` adds a Run dropdown to the header (the single view) that lists the
// open project's script.json and emits the picked command for the parent to run,
// plus a Skill dropdown that lists the project's .claude/skills and invokes the
// picked one in this session (types its /<slug>).
// `persistKey` opts this terminal into a durable connection (kept alive across
// unmount via useTerminalConnections, keyed by this stable slot id — the grid cell's
// id or the single view). Absent => an ephemeral slot torn down on unmount.
const props = defineProps<{
  sessionId: string | null;
  // The user opens that session now; absent for a cell that goes on with one it had.
  opened?: boolean;
  connectKey: number;
  cwd?: string | null;
  devTerminal?: boolean;
  command?: RunCommand | null;
  // A configured launcher (shell/codex/command), or the OS default shell
  // (`{ shell: true }`) — persistent & reattachable, connects to /ws/launch instead of
  // resuming a Claude session.
  launcher?: ConfiguredLauncher | { shell: true } | null;
  // Which agent this terminal runs. Anything but "claude" connects to that agent's own
  // endpoint — one per agent, `/ws/<agent>` — instead of /ws. Absent means Claude.
  agent?: TerminalAgent;
  // A custom agent's id (#1414), when the Agent Picker started this terminal from one of the
  // user's own ways of running Claude Code. `agent` stays "claude" — that is what it runs.
  customAgent?: string | null;
  // The account a new session starts on (#2215) — one of the user's second logins.
  account?: string | null;
  // The remote host this terminal runs on (#3506), or absent for this machine. See remoteCell.ts.
  remoteHost?: string | null;
  // Provider/model picked in the launch form, for this session only (#584).
  launch?: LaunchChoice | null;
  runMenu?: boolean;
  // The Outputs menu (#4052) on a cell without the Run / Skill / Mulmo menus — a shell, whose script
  // renders into the same folders an agent's would. `runMenu` already brings it.
  outputsMenu?: boolean;
  // The cell's attention status, so the Outputs menu reads its folders again when a turn ends (#4052).
  attention?: AttentionStatus | null;
  // Hide this terminal's own header row (used when a grid cell is zoomed: the cell's
  // header already shows dir + activity, so the embedded header would just be clutter).
  hideHeader?: boolean;
  // Grid zoom state, so the terminal can grab keyboard focus after an expand/collapse teleport
  // (which blurs it). `expanded` = this cell is the big one; `zoomed` = SOME cell is expanded.
  expanded?: boolean;
  zoomed?: boolean;
  // Another view is drawn over this terminal (the cell's chat view), so its screen is not what the
  // user is looking at. A viewed pane suppresses "blocked" on the grounds that the prompt is in
  // front of them; under a cover it is not, and a permission prompt would wait there unseen.
  covered?: boolean;
  persistKey?: string | null;
  // The host's header-lead slot carries a path menu with "Insert a file path" (a session cell), so a
  // failed drop can point there even when the header buttons no longer include the paperclip.
  pathMenuPicker?: boolean;
  // Whether the host can open this session's conversation pane, which is the way further back
  // offered while the user is scrolled up inside a full-screen agent (#3650).
  conversationOpenable?: boolean;
  // The CANVAS side of <cwd>/.mulmoterminal.json — palette, font — is NOT a prop: this
  // component resolves it from its own cwd (see `dirConfig` below). It used to arrive as four
  // props, and four separate hosts each had to remember to pass them; two didn't, so a shell
  // cell silently ignored every directory setting (#902). The header props below stay, because
  // the CHROME around the terminal is the host's to style, not this component's.
  //
  // Which directory to read that from, for a host whose `cwd` is deliberately unset (the single
  // view). Only a starting hint — the server-confirmed cwd wins as soon as it is known.
  dirCwd?: string | null;
  dirName?: string | null;
  dirBadgeColor?: string | null;
  // The header row's own colors (matches the grid cell's row-1 header): background,
  // text, and the icon buttons. Hex #rrggbb or null for the theme default.
}>();
const emit = defineEmits<{
  (e: "session" | "cwd", value: string): void;
  (e: "credential", credential: CellCredential | null): void;
  (e: "exit", exitCode: number | null, session: SessionExit): void;
  (e: "run", command: RunCommand): void;
  // `input`: the user typed (or pasted) into this terminal. Output the server writes back never
  // fires it.
  //
  // DECLARING `input` is load-bearing. xterm keeps a hidden <textarea> that fires a NATIVE
  // `input` event on every keystroke and all through IME composition, and it bubbles to this
  // component's root — but a declared emit is excluded from fallthrough, so a parent's `@input`
  // binds to the component event alone. Remove the declaration and that same `@input` silently
  // becomes a native listener, firing on composition and bypassing the pointer/focus filtering in
  // terminalUserInput that is the entire reason this event exists. Pinned by a spec.
  //
  // `canvas`: a deck from the Mulmo menu was seeded onto this session's Canvas and is waiting to
  // be shown. The card is already written when this fires; the grid owns the right pane, so
  // revealing it is the only part this component cannot do itself (#1948).
  //
  // `open-conversation`: the way further back than a full-screen agent scrolls (#3650). The pane
  // is the grid's, like the Canvas.
  (e: "input" | "canvas" | "open-conversation"): void;
}>();

// The durable runtime (socket + xterm) lives in the manager, keyed by a stable slot
// id. A persisted slot survives this component's unmount; an ephemeral one is torn
// down. Captured once — the key is stable for the component's life.
const slotKey = props.persistKey ?? `ephemeral-${crypto.randomUUID()}`;
function currentTarget(): conn.ConnTarget {
  return {
    sessionId: props.sessionId,
    opened: !!props.opened,
    cwd: props.cwd ?? null,
    devTerminal: !!props.devTerminal,
    command: props.command ?? null,
    launcher: props.launcher ?? null,
    agent: props.agent ?? "claude",
    customAgent: props.customAgent ?? null,
    account: props.account ?? null,
    launch: props.launch ?? null,
    remoteHost: props.remoteHost ?? null,
  };
}

const terminalRef = ref<HTMLDivElement>();
// Connection status + server-resolved cwd are projected reactively from the manager.
const status = computed(() => conn.connView.get(slotKey)?.status ?? "connecting");
// Connection pill colours. The *-bg tokens aren't in Tailwind's palette, so the
// backgrounds come through as arbitrary var() values.
const statusClass = computed(() => {
  if (status.value === "connected") return "bg-[var(--ok-bg)] text-ok";
  if (status.value === "connecting") return "bg-[var(--warn-bg)] text-warn";
  return "bg-[var(--err-deep)] text-err";
});
// The server-resolved cwd of the connected session (the open project), used by the
// Run menu so it lists THAT directory's scripts. Falls back to the requested cwd.
const serverCwd = computed(() => conn.connView.get(slotKey)?.serverCwd ?? props.cwd ?? null);
// The Outputs menu's seen mark, held here because the header — and the menu in it — is unmounted
// while another cell is enlarged, and coming back must not count what arrived meanwhile as seen.
const outputsSeenMs = ref<number | null>(null);
watch(serverCwd, () => {
  outputsSeenMs.value = null;
});
const inCopyMode = computed(() => conn.connView.get(slotKey)?.inCopyMode ?? false);
const { copyModeBanner } = useCopyModeBanner();
// The way further back than the terminal scrolls, only where the host can show it. In copy-mode tmux
// scrolls and knows its top (#3649); outside it the program took the wheel, and all that is known is
// that the user went up (#3650). The wheel's own flag is up for a copy-mode scroll too — tmux is the
// program the browser sees — so it is held until the server's copy-mode answer has had time to land,
// or the button would flash on the first notch of every copy-mode scroll.
const APP_SCROLL_HOLD_MS = 400;
const scrolledUpInApp = useHeldFlag(() => conn.connView.get(slotKey)?.scrolledUpInApp ?? false, APP_SCROLL_HOLD_MS);
const offersConversation = computed(() => {
  const atTopOfCopyMode = conn.connView.get(slotKey)?.copyModeAtTop ?? false;
  return (inCopyMode.value ? atTopOfCopyMode : scrolledUpInApp.value) && props.conversationOpenable === true;
});
// Copy-mode is left first, so closing the conversation comes back to a live terminal rather than to
// a history view where typing reaches nothing.
function openConversation(): void {
  if (inCopyMode.value) conn.exitCopyMode(slotKey);
  emit("open-conversation");
}
const heatView = computed(() => {
  const view = conn.connView.get(slotKey);
  return { level: view?.heatLevel ?? 0, finales: view?.heatFinales ?? 0 };
});
// Focus goes back to the terminal: the button took it, and the next key is meant for the agent.
function exitCopyMode() {
  conn.exitCopyMode(slotKey);
  conn.focus(slotKey);
}

// This terminal's directory settings, resolved HERE rather than handed down (#909). Keyed on the
// server-confirmed cwd — better than a host's copy, since the server may have rejected the
// requested directory and started somewhere else. useDirConfig shares one fetch per cwd, so a host
// that also reads the config for its own chrome costs nothing extra.
//
// `dirCwd` covers the one host that cannot supply `cwd`: the single view leaves it unset on purpose
// (passing it would put `?cwd=` on the WebSocket and change what the server connects to), so
// without a hint its palette would resolve only once the session reports back — a visible flash of
// the app-wide theme first. Unlike the four style props this replaces, forgetting this one costs a
// moment's delay, not a silently dead setting.
// What this server may be asked about: nothing, for a terminal on another machine (remoteCell.ts).
const localCwd = computed(() => onThisMachine(props.remoteHost, serverCwd.value));
const localSession = computed(() => onThisMachine(props.remoteHost, props.sessionId));
const isRemote = computed(() => isRemoteHost(props.remoteHost));
// A remote cell's socket runs through a tunnel the user opened themselves, so "disconnected" alone
// sends them looking at MulmoTerminal when the usual cause is that `ssh -L` has ended.
const tunnelHint = computed(() => (isRemote.value && status.value === "disconnected" ? t("tips.cell.remoteTunnelDown", { host: props.remoteHost }) : null));
const dirConfigCwd = computed(() => dirKeyOf(props.remoteHost, serverCwd.value ?? props.dirCwd ?? null));
// This terminal's directory as the header, menus and git chip ask about it: on its host (dirAddress.ts).
const menuDir = computed(() => dirKeyOf(props.remoteHost, serverCwd.value));
const { config: dirConfig } = useDirConfig(dirConfigCwd);

// The running model, so header buttons/chips can substitute `${model}`.
const { context: sessionContext } = useSessionContext(
  localSession,
  localCwd,
  computed(() => props.agent ?? "claude"),
);
// What GET /api/header resolves for this terminal's directory: the user's configured action buttons
// (or the built-in defaults), and the per-tree values the directory reserved (#1367).
//
// Fetched for EVERY terminal, including a command/launcher one. The two halves answer different
// questions and the fetch used to be skipped on the strength of the first: buttons target a running
// agent session, which those cells do not have. The env values describe the DIRECTORY, and a
// launcher cell is where `yarn dev` actually runs — so it is the one cell that most needs to say
// which port it got. The buttons stay suppressed below rather than by withholding the request.
const {
  buttons: resolvedButtons,
  commands: resolvedCommands,
  env: worktreeEnv,
} = useHeaderButtons({
  cwd: menuDir,
  // A remote session is the remote's own to resolve buttons for, and the request goes there.
  session: computed(() => props.sessionId ?? null),
  agent: computed(() => props.agent ?? "claude"),
  model: computed(() => sessionContext.value?.model ?? null),
});
function forThisCell(entries: HeaderEntry[]): HeaderEntry[] {
  if (props.command || props.launcher) return [];
  return isRemote.value ? remoteHeaderEntries(entries) : entries;
}
const headerButtons = computed(() => forThisCell(resolvedButtons.value));

// `input`/`open` dispatch client-side. `shell` hands off to a command cell: the browser never holds the
// command — it emits the button id + this session's context, and the server re-resolves it (see /ws/run).
function onHeaderButton(button: HeaderButton): void {
  if (button.run !== "shell") {
    // The banner the drop/paste hints use: a picker or a reveal that could not run says so HERE,
    // rather than in a console nobody has open (#1447).
    runHeaderButton(button, slotKey, serverCwd.value, (message) => void showHint(message, "folder_open"));
    return;
  }
  const command: RunCommand = {
    source: "button",
    buttonId: button.id,
    label: button.label,
    cwd: serverCwd.value,
    session: props.sessionId,
    agent: props.agent ?? "claude",
    model: sessionContext.value?.model ?? null,
  };
  emit("run", command);
}
// The command palette lists these and runs a pick through onHeaderButton, as the header does (#2465).
usePaletteHeaderEntries(slotKey, {
  buttons: () => headerButtons.value,
  commands: () => forThisCell(resolvedCommands.value),
  run: onHeaderButton,
  // And the Run and Skill menus' entries, only where this terminal shows those menus (#2697).
  menus: () => (props.runMenu ? { cwd: menuDir.value, runScript: (command) => emit("run", command), runSkill: onSkill } : null),
});
// A skill picked from the header Skill menu runs IN this session (not a spare cell
// like a script): type its invocation and submit, exactly like a `run:"input"` button.
function onSkill(slug: string): void {
  conn.submitText(slotKey, skillSeed(slug, props.agent ?? "claude"));
}

const { storiesRoots } = useAppConfig();

// A deck picked from the Mulmo menu. The card is built by the SAME function the file tree's row
// menu uses, so the wire path, the named root and the server's `expectPath` check are one
// implementation rather than two that agree today (#1948).
//
// A refusal goes to this terminal's hint, not to a Files pane: the click was on the header, which
// is where `runHeaderButton` already reports what it could not do. `none` cannot happen for a deck
// the menu offered — it is gated on `canOpenInCanvas` — but it is a refusal here rather than a
// silence, because a click that was offered must never look ignored (#1941).
async function onDeck(absolutePath: string): Promise<void> {
  const session = localSession.value;
  if (!session) return void showHint(isRemote.value ? REMOTE_CELL_DECLINE_EN : DECK_NO_SESSION_EN, DECK_ICON);
  const result = await buildCanvasCard(absolutePath, storiesRootsFrom(storiesRoots.value));
  if (result.kind !== "card") return void showHint(result.kind === "refused" ? result.reason : DECK_UNSUPPORTED_EN, DECK_ICON);
  // Re-asked after the await, like every other late reply here: the cell can be handed a different
  // session while the reopen is in flight, and seeding the card onto the new one would put a deck
  // nobody asked for on someone else's Canvas.
  if (props.sessionId !== session) return;
  if (!(await seedCanvasCard(session, result.card))) return void showHint(DECK_SEED_FAILED_EN, DECK_ICON);
  if (props.sessionId === session) emit("canvas");
}

// Git status chip, in this header. A session cell (devTerminal) shows its own chip instead, so the
// cwd is nulled there to skip redundant polling; a thumbnail hides the header, and with it the chip.
const gitCwd = computed(() => (props.devTerminal ? null : menuDir.value));
const { status: gitStatus } = useGitStatus(
  gitCwd,
  computed(() => props.hideHeader === true),
);
const dragOver = ref(false);
const { fontSize } = useTerminalFontSize();

// A dir-pinned theme wins over the app-wide selection for this terminal's canvas,
// then per-key `colors` override on top (so a dir can tweak just the background
// without restating a whole palette).
function effectiveTermTheme(): ITheme {
  const { theme, colors } = dirConfig.value;
  const base = theme ? termThemeFor(theme) : currentTermTheme();
  return colors ? { ...base, ...colors } : base;
}

// Same precedence as the theme: a dir pin wins, otherwise the app-wide value — per-browser for
// the size (Settings), from config.json for the family.
function effectiveFont(): conn.TerminalFont {
  const { fontSize: dirSize, fontFamily: dirFamily } = dirConfig.value;
  return { size: dirSize ?? fontSize.value, family: dirFamily ?? globalFontFamily.value };
}
const dirBadgeStyle = computed(() => badgeStyleFor(props.dirBadgeColor));
// From this terminal's OWN dirConfig, like the theme and font above (#909). Handing these down as
// props is what left the Shell and Command cells uncoloured for three releases (#1006): a host
// that forgets one gets a silently dead setting, and nothing fails.
const headerStyle = computed(() => terminalHeaderStyleFor(dirConfig.value.headerColor, dirConfig.value.headerTextColor, dirConfig.value.buttonColor));

// Voice input: a mic in the header transcribes speech (locally, via whisper.cpp)
// and inserts it at the prompt for the user to review and submit — same channel as
// a typed path. `insertText` is hoisted (function declaration), so referencing it
// here before its definition is fine; it only runs at transcript time.
// Append a trailing space so consecutive VAD segments stay separated ("hello
// world", not "helloworld") when dictating multiple phrases into the prompt.
const voice = useVoiceInput({ onTranscript: (text) => insertText(`${text} `) });
function voiceTitle(): string {
  if (voice.listening.value) return t("tips.cell.voiceStop");
  if (voice.downloading.value) return t("tips.cell.voiceDownloading");
  if (!voice.available.value) return t("tips.cell.voiceEnable");
  return t("tips.cell.voiceStart");
}
function voiceIcon(): string {
  if (voice.listening.value) return "stop";
  if (voice.downloading.value || voice.transcribing.value) return "progress_activity";
  return "mic";
}

let resizeObserver: ResizeObserver;
// The element this view attached the slot to, kept because a template ref is ALREADY null by the
// time `unmounted` runs (#1178): passing `terminalRef.value` to detach handed it null every time,
// which is the one argument that skips its "a newer attach already took over" guard. A slot torn
// off by a late unmount stops fitting for good — see conn.fit.
let attachedHost: HTMLElement | null = null;

onMounted(() => {
  // Probe voice-input capability so the mic button shows only where supported.
  voice.refreshAvailability().catch(() => {});

  const container = terminalRef.value;
  if (!container) return;
  attachedHost = container;
  // Attach this view to its durable slot: creates + connects the runtime on first
  // mount, or re-parents the already-live xterm here on a remount (no cold resume).
  // session/cwd/exit are forwarded so the parent's existing wiring is unchanged.
  conn.attach(
    slotKey,
    currentTarget(),
    {
      onSession: (id) => emit("session", id),
      onCwd: (c) => emit("cwd", c),
      onCredential: (credential) => emit("credential", credential),
      onExit: (exitCode, session) => emit("exit", exitCode, session),
      onInput: () => emit("input"),
      onInputDropped: (willReconnect) => void showHint(willReconnect ? INPUT_DROPPED_EN : INPUT_DROPPED_ENDED_EN, "cloud_off"),
    },
    container,
    effectiveTermTheme(),
    effectiveFont(),
  );

  // Auto-resize: fit the slot's xterm to this container and push the size to the PTY.
  resizeObserver = new ResizeObserver(() => conn.fit(slotKey));
  resizeObserver.observe(container);
});

// This cell may live under <KeepAlive> (the grid): a top-tab switch DEACTIVATES it,
// moving its DOM to the cache rather than unmounting. A detached element gets no
// ResizeObserver callbacks, so — unlike display:none — the xterm is never fit to a zero
// box and the PTY keeps its size. Still, stop observing while cached (hygiene) and force
// a refit on return, so a window resize that happened while the grid was away is applied.
onDeactivated(() => resizeObserver?.disconnect());
onActivated(() => {
  const container = terminalRef.value;
  if (container) resizeObserver?.observe(container);
  conn.fit(slotKey);
  // Refocusing the right cell on return is driven centrally by TerminalGrid (which knows
  // the last-focused cell) — a per-cell focus here would fight it across cells.
});

// Reconnect (resume a different session / start fresh) on every user action.
// A user action picks a new target, so point the slot at the new session/cwd and
// reconnect (closing the previous socket, which falls back to the server's grace).
watch(
  () => props.connectKey,
  () => {
    conn.retarget(slotKey, currentTarget());
    conn.focus(slotKey);
  },
);

// Report to the server whether this terminal is the user's actively-viewed pane, so
// an unfocused grid cell can surface blocked/done and a viewed one stays suppressed.
const managesAttention = computed(() => terminalManagesAttention(!!props.command, !!props.launcher));
const viewActive = computed(() => terminalViewActive(!!props.devTerminal, !!props.expanded) && !props.covered);
function pushView(active: boolean) {
  if (managesAttention.value) conn.sendView(slotKey, active, !active && !!props.covered);
}
// Send on (re)connect and whenever zoom changes. A persisted slot keeps its socket
// open across deactivate/unmount (kept-alive grid page switch, single<->grid toggle),
// so we MUST clear `active` when hidden — otherwise the server keeps suppressing
// blocked/done for a session the user is no longer viewing. Re-assert on show.
// `covered` is watched too: a tiled cell is not the viewed pane either way, so covering it changes
// nothing about `viewActive` and would otherwise never be reported.
watch([status, viewActive, () => !!props.covered], ([s, active]) => {
  if (s === "connected") pushView(active);
});
onDeactivated(() => pushView(false));
onActivated(() => pushView(viewActive.value));
onUnmounted(() => pushView(false));

// xterm can't read CSS variables, so repaint its canvas palette when the theme changes (keeps an
// already-open terminal in sync with the rest of the app). A dir-pinned theme ignores the app-wide
// change; a change to the pin itself repaints.
//
// Watched as the RESOLVED palette, not as a list of the inputs it is derived from. That list used
// to name themeId and the two dir keys, and missed the user's own themes: those arrive from
// /api/config AFTER the terminal is built, and the selected id does not change when they land — so
// a custom theme's terminals kept the built-in default until the user re-picked a theme (#1943).
// A computed cannot miss an input the way a hand-written list can.
//
// Compared as a serialized key because the themes array is REBUILT on every config read: watching
// the object itself would fire on identity alone and push a redundant repaint at every terminal of
// every user, including the ones who defined no themes at all.
const termTheme = computed<ITheme>(() => effectiveTermTheme());
watch(
  () => JSON.stringify(termTheme.value),
  () => {
    conn.setTheme(slotKey, termTheme.value);
  },
);

// The font, unlike the palette, changes the cell metrics — conn.setFont re-fits and pushes the
// new cols/rows to the PTY, so the ResizeObserver above is not what reacts here (the host element
// never resized; only what fits inside it did). `globalFontFamily` is in the list because it
// hydrates from /api/config asynchronously, so a terminal mounted before that lands is corrected
// here rather than staying on the built-in stack. The dir values are watched for the same reason:
// on a fresh load useDirConfig has nothing cached, so the terminal is BUILT with the app-wide font
// and the directory's arrives only once /api/dir-config resolves.
watch([fontSize, globalFontFamily, () => dirConfig.value.fontSize, () => dirConfig.value.fontFamily], () => {
  conn.setFont(slotKey, effectiveFont());
});

// Expanding/collapsing a grid cell teleports it in the DOM, which blurs the xterm textarea — so the
// user has to click before typing. Refocus the cell that should now be active: the one that became
// big (expanded), or the one returning to the grid on a full collapse (`!zoomed`). On a switch to
// ANOTHER cell (still zoomed) we skip, letting the newly-big cell claim focus. Refocus once after the
// teleport (nextTick, covers reduced-motion) and again once the FLIP animation lands.
let refocusTimer: ReturnType<typeof setTimeout> | undefined;
watch(
  () => props.expanded,
  (expanded) => {
    // Cancel this cell's pending refocus FIRST, before the early return: a cell that just shrank
    // (A → B) must drop its stale timer, or it fires ~FLIP_MS later and steals focus back. Clearing
    // here means a surviving timer only ever reflects the cell's current, unchanged state.
    clearTimeout(refocusTimer);
    if (!shouldRefocusOnZoomChange(!!expanded, props.zoomed)) return;
    if (attachedHost && !enlargedMayTakeFocus(tileUidOf(attachedHost))) return;
    const refocus = (): void => {
      if (!attachedHost || enlargedMayStillTakeFocus(tileUidOf(attachedHost))) conn.focus(slotKey);
    };
    void nextTick(refocus);
    refocusTimer = setTimeout(refocus, FLIP_MS + 30);
  },
);
onUnmounted(() => clearTimeout(refocusTimer));

// The same teleport changes this cell's BOX, and without an unmount nothing re-runs attach's fit —
// the ResizeObserver is the only thing left to notice, and a slot that has lost its observer or its
// attachment then keeps whatever size it had: a parked-width screen inside an enlarged pane (#1178).
// Both directions need it, so this is not folded into the refocus watcher above, which deliberately
// skips the cell that just shrank.
let refitTimer: ReturnType<typeof setTimeout> | undefined;
watch(
  () => props.expanded,
  () => {
    clearTimeout(refitTimer);
    void nextTick(() => conn.fit(slotKey));
    refitTimer = setTimeout(() => conn.fit(slotKey), FLIP_MS + 30);
  },
);
onUnmounted(() => clearTimeout(refitTimer));

// Submit a GUI-originated message into the PTY (the GUI->LLM feedback path) and the
// explicit close-button close. Both delegate to the slot's durable runtime.
function submitText(text: string): boolean {
  return conn.submitText(slotKey, text);
}
function terminate() {
  conn.terminate(slotKey);
}
/** Let go of the terminal and leave the session alone. */
function release() {
  conn.release(slotKey);
}
// The current xterm buffer as plain text, for a caller outside the terminal.
function readOutput(options?: { joinWrapped: boolean }): string {
  return conn.readBuffer(slotKey, options);
}
// The mic, asked for by name (a key, the palette, a header button): false where it cannot listen.
function toggleVoice(): boolean {
  if (!voice.capable.value) return false;
  void voice.toggle();
  return true;
}

defineExpose({ submitText, terminate, release, readOutput, showHint, toggleVoice });

// Insert text (a path, or space-joined paths) at the terminal cursor via the
// normal input channel — no trailing CR, so the user reviews and submits.
function insertText(text: string) {
  conn.insertText(slotKey, text);
}

// Drop a file onto the terminal to insert its absolute path, like a native
// terminal. Browsers expose the real path only via the drag's file:// URIs
// (text/uri-list); the File object hides it.
//
// The path is preferred whenever the drag carries one: it names the user's own file, so
// editing it afterwards means editing the file they dropped rather than a copy. When it is
// withheld — Chrome always, and every browser when this page is open from another machine,
// where a local path would name nothing on the host — the bytes are sent instead and the copy's
// path is inserted. Only a drag carrying neither falls back to the hint.
function onDrop(e: DragEvent) {
  dragOver.value = false;
  const dt = e.dataTransfer;
  if (!dt || !dragCarriesFiles(dt.types)) return; // not a file drop — leave text drags alone
  e.preventDefault();
  const text = dropTextFromUriList(dt.getData("text/uri-list") || dt.getData("text/plain"));
  // The files are only read when the plan can use them: a path the browser gave settles a local drop,
  // as it always did (#2669).
  // A path the browser gave names a file on THIS machine, which a remote cell's agent cannot read,
  // so a remote cell sends the bytes, as a page open from another machine does.
  const remote = isRemoteServer() || isRemote.value;
  const files = text && !remote ? [] : Array.from(dt.files);
  const plan = dropPlan({ pathText: text, fileCount: files.length, remoteServer: remote });
  if (plan === "insert-path") insertText(text);
  else if (plan === "upload") enqueueDrop(files);
  else showDropHint();
}

// Send each dropped file and insert the paths together, so a multi-file drop reads as one
// argument list rather than arriving a word at a time. Sequential on purpose: these are whole
// files, and several large ones at once would compete for the same upload.
const DROP_UPLOADING_EN = "Sending the dropped file to the terminal…";
// The path hint would send the user to the file picker, which cannot help when the problem is
// that nothing is running to receive the file.
// The Mulmo menu's three ways to end without a Canvas. All say what to do next, because the button
// was OFFERED — the user has already been told this deck can be shown (#1941).
const DECK_ICON = "space_dashboard";
const DECK_NO_SESSION_EN = "Start the terminal first — a deck is shown beside a running session.";
const DECK_UNSUPPORTED_EN = "this server cannot show that deck — it is outside the directory it serves stories from";
const DECK_SEED_FAILED_EN = "could not put the deck on the Canvas — the server did not accept it";

const DROP_NO_SESSION_EN = "Start the terminal first — there's no session yet to send the file to.";
// A saved file belongs to the session it was uploaded for, which is the only one granted its
// directory — so a path from before a session change names something this terminal cannot read.
const DROP_SESSION_CHANGED_EN = "This terminal moved to a different session while the file was sending — drop it again.";
// How many batches are queued or in flight. A count rather than a flag because a second drop
// arriving mid-upload would otherwise have whichever finished first hide the indicator out from
// under the other.
const dropUploads = ref(0);
const dropUploading = computed(() => dropUploads.value > 0);
const dropUploadingText = ref(DROP_UPLOADING_EN);

// Batches are serialized, not run in parallel: two racing uploads insert their paths in
// COMPLETION order rather than the order they were dropped, so the terminal receives an
// argument list the user did not choose — and a fast small file overtakes a slow large one
// every time (found by Codex review).
let dropChain: Promise<void> = Promise.resolve();
function enqueueDrop(files: File[]) {
  dropUploads.value += 1;
  dropChain = dropChain
    .then(() => uploadAndInsert(files))
    // The chain has to survive a failure: a rejected link would silently swallow every batch
    // dropped after it, for as long as the terminal stays open.
    .catch((err) => console.error("[drop] could not send a dropped file", err))
    .finally(() => (dropUploads.value -= 1));
}

async function uploadAndInsert(files: File[]) {
  const session = props.sessionId;
  if (!session) return void showHint(DROP_NO_SESSION_EN);
  // Shown in English first and swapped when the (server-cached) translation lands, like the hint.
  void translateUiSentence(DROP_UPLOADING_EN, "mulmoterminal-ui").then((translated) => (dropUploadingText.value = translated));
  const outcome = await uploadDropBatch(
    session,
    files,
    () => props.sessionId,
    (id, file) => uploadDroppedFile(id, file, props.remoteHost ?? null),
  );
  if (outcome.kind === "stale") return void showHint(DROP_SESSION_CHANGED_EN);
  if (outcome.kind === "failed") return void showHint(dropUploadErrorMessage(outcome.status));
  insertText(toInsertText(outcome.paths));
}

function onDragOver(e: DragEvent) {
  if (!e.dataTransfer || !dragCarriesFiles(e.dataTransfer.types)) return;
  e.preventDefault(); // required for the drop event to fire
  dragOver.value = true;
}

// Shown when a drop could not be turned into a path — the browser withheld it and there were
// no bytes to send either, or the upload failed. Saying so beats leaving the failed drop
// looking like nothing happened. Which picker it points at is `dropHintEnglish`'s call.
// Input into a terminal whose socket is down. The status pill says "disconnected", but it is in a
// header a grid cell hides (filmstrip) and nobody watches a pill while typing — so input that went
// nowhere looks exactly like a terminal that received it and printed nothing. Rate-limited by
// useTerminalConnections, and it names the recovery, because the reconnect is automatic and
// waiting IS the right move.
//
// "sent" rather than "typed": the same banner now answers for a header button and a picked skill
// (#1315), and someone who pressed a button did not type anything.
const INPUT_DROPPED_EN = "Not connected — what you sent didn't reach the terminal. Reconnecting…";
// The same silence, but nothing is coming to end it: an exited session, a superseded tab, a Run
// cell whose command finished. Telling those to wait for a reconnect would replace one misleading
// message with another, which is the very thing this banner exists to stop.
const INPUT_DROPPED_ENDED_EN = "This session has ended — what you sent didn't reach the terminal.";
const dropHint = ref(false);
const dropHintText = ref("");
// The banner started as the file-drop hint and is now shared, so the icon travels with the
// sentence: a connection notice under a paperclip reads as a failed attachment.
const DROP_HINT_ICON = "attach_file";
const dropHintIcon = ref(DROP_HINT_ICON);
const DROP_HINT_MS = 6000;
let dropHintTimer: ReturnType<typeof setTimeout> | undefined;
// Two hints can now overlap (a failed drop, a failed paste), and a translation that resolves
// after the next hint has replaced the text would otherwise put the OLD sentence back.
let hintRequest = 0;
async function showHint(english: string, icon: string = DROP_HINT_ICON) {
  const request = ++hintRequest;
  dropHintText.value = english; // show immediately; the translation (server-cached) swaps in
  dropHintIcon.value = icon;
  dropHint.value = true;
  clearTimeout(dropHintTimer);
  dropHintTimer = setTimeout(() => (dropHint.value = false), DROP_HINT_MS);
  const translated = await translateUiSentence(english, "mulmoterminal-ui");
  if (request === hintRequest && dropHint.value) dropHintText.value = translated;
}
const showDropHint = () =>
  void showHint(dropHintEnglish({ pickerButton: hasPickFileButton(headerButtons.value), pathMenuPicker: props.pathMenuPicker === true }));
onUnmounted(() => clearTimeout(dropHintTimer));

// Paste a screenshot to insert the path of the file the server saves it as (#938). Same
// destination as a dropped file, reached without the round trip through one: a screenshot on
// the clipboard never has to be written somewhere first and picked back up. Text pastes never
// reach this — the handler declines them and xterm's own paste handling runs as before.
const onPaste = createImagePasteHandler({
  sessionId: () => props.sessionId ?? null,
  insertText,
  onError: (message) => void showHint(message),
  host: () => props.remoteHost ?? null,
});

onUnmounted(() => {
  resizeObserver?.disconnect();
  // Persisted slot: detach the view but KEEP the connection alive (the whole point —
  // navigating away / off-page paging doesn't reap the PTY). Ephemeral slot: tear it down.
  if (props.persistKey && attachedHost) conn.detach(slotKey, attachedHost);
  else conn.release(slotKey);
});
</script>

<template>
  <div class="relative flex h-full min-h-0 min-w-0 flex-1 flex-col bg-base">
    <!-- Same height, padding and gap as the cell's own header row above it (CELL_HEADER), so the two
         read as one 68px piece of chrome rather than two. The height is FIXED rather than left to
         `py-*` + content: this row's tallest child is an 18px icon in a `p-0.5` button — 22px, since
         `.material-symbols-outlined` sets `line-height: 1` — and the old `py-2` around that came to
         38px, four more than row 1. Nothing here is taller than 34px, and `flex-none` keeps the
         terminal below from compressing it.
         Not the CELL_HEADER constant itself: that carries `border-b`, which belongs under the row
         that has another row beneath it, not under the one the terminal starts below. -->
    <div
      v-if="!hideHeader"
      class="flex h-[34px] flex-none items-center gap-2 bg-[var(--cell-header-bg,var(--bg-panel))] px-2 font-sans text-[14px] text-[var(--cell-header-fg,var(--text))]"
      :style="headerStyle"
    >
      <!-- No "Terminal" heading. It was the page title of the single view, which no longer exists
           (the router has no route for it) — every caller now embeds this inside a cell whose own
           header row already says which cell it is. It outlived its context as the largest, boldest
           text in a cell while saying the least, and on a command or launcher cell it contradicted
           the row above it, which names the program actually running. -->
      <span
        v-if="dirName"
        class="max-w-[16ch] truncate rounded-[10px] px-2 py-px text-[11px] font-semibold leading-[1.6]"
        :style="dirBadgeStyle"
        :data-tip="dirName"
        >{{ dirName }}</span
      >
      <!-- This row's LEADING context, opposite the actions in `ml-auto` below. A session cell fills
           it with its path menu, which is the better place for a path than its own info row — that
           row is what you scan across nine cells, this is what you read about the one in front of
           you. The command and launcher cells fill nothing and keep the branch chip: their own
           header (CellShell) carries no git, so it is the only place they have for it. A default
           rather than a `hideGit` prop, so who owns this space is answered by whoever fills it. -->
      <slot name="header-lead">
        <GitBranchChip :status="gitStatus" />
        <!-- Beside the branch chip and only in the DEFAULT slot, so it lands exactly where the
             command and launcher cells have room for it (#1367). A session cell fills this slot
             with its path menu and shows the same values through its own `env` chip, so nothing is
             drawn twice. -->
        <WorktreeEnvChip :values="worktreeEnv" />
      </slot>
      <!-- Only while something is wrong with the CONNECTION. This is the socket's state, not the
           agent's — a cell's own dot already says whether the agent is working or waiting — and a
           permanent green "connected" on every cell in the grid says nothing anyone reads. It has
           to stay for the other values: "connecting" is why a terminal is blank, and the error
           state is why it stopped taking input. -->
      <span v-if="status !== 'connected'" data-testid="term-conn-status" class="rounded-[4px] px-2 py-0.5 text-[12px]" :class="statusClass">{{ status }}</span>
      <span v-if="tunnelHint" data-testid="term-tunnel-hint" class="min-w-0 truncate text-[12px] text-secondary" :data-tip="tunnelHint">{{ tunnelHint }}</span>
      <RunMenu v-if="runMenu" :cwd="menuDir" @run="(c) => emit('run', c)" />
      <SkillMenu v-if="runMenu" :cwd="menuDir" @skill="onSkill" />
      <MulmoMenu v-if="runMenu && !isRemote" :cwd="serverCwd" @deck="onDeck" />
      <OutputsMenu
        v-if="(runMenu || outputsMenu) && !isRemote"
        v-model:seen="outputsSeenMs"
        :cwd="serverCwd"
        :session="localSession"
        :attention="attention ?? null"
      />
      <!-- flex-none: the lead slot beside it now grows and truncates (a path), and without this the
           actions would shrink to make room and clip their own icons. -->
      <div class="ml-auto inline-flex flex-none items-center gap-1">
        <template v-for="b in headerButtons" :key="b.id">
          <HeaderButtonFolder v-if="isHeaderFolder(b)" :folder="b" @pick="onHeaderButton" />
          <button v-else type="button" :class="HEADER_BUTTON_CLASS" :data-tip="b.label" :aria-label="b.label" @click="onHeaderButton(b)">
            <HeaderButtonGlyph :emoji="b.emoji" :icon="b.icon" />
          </button>
        </template>
        <button
          v-if="voice.capable.value"
          type="button"
          class="inline-flex cursor-pointer items-center rounded-[4px] border-0 bg-transparent p-0.5 hover:bg-selected"
          :class="voice.listening.value ? 'animate-cell-pulse text-[#e5484d]' : 'text-[var(--cell-btn,var(--text-muted))] hover:text-fg'"
          :data-tip="voiceTitle()"
          :aria-label="voiceTitle()"
          @click="voice.toggle()"
        >
          <span
            class="material-symbols-outlined text-[18px]"
            :class="{ 'animate-spin': voice.downloading.value || voice.transcribing.value }"
            aria-hidden="true"
            >{{ voiceIcon() }}</span
          >
        </button>
        <!-- A grid cell injects its SESSION actions (GitHub / ask / copy / timeline) here, so they
             sit with this row's own ones. Reorder / zoom / park / close are NOT here: they act on
             the cell, not on the session, and stay on the cell's own header row. -->
        <slot name="header-actions" />
      </div>
    </div>
    <div
      ref="terminalRef"
      class="min-h-0 flex-1 p-1"
      :class="{ '[outline:2px_dashed_var(--accent)] [outline-offset:-2px]': dragOver }"
      @dragover="onDragOver"
      @dragleave="dragOver = false"
      @drop="onDrop"
      @paste.capture="onPaste"
    />
    <TerminalBackground :background="dirConfig.backgroundImage" :class="hideHeader ? 'top-0' : 'top-[34px]'" />
    <CpuHeatOverlay :session-id="sessionId" :heat-level="heatView.level" :heat-finales="heatView.finales" :class="hideHeader ? 'top-0' : 'top-[34px]'" />
    <!-- Below the header row, which it must not cover: that row holds the actions a user in this
         state may reach for. 42px is the row's fixed 34px plus the same 8px gap as `top-2`.
         One column for both, so the button sits under the banner however many lines the banner
         wraps to; the column itself takes no clicks, or it would cover the terminal's top rows. -->
    <div class="pointer-events-none absolute inset-x-0 z-20 flex flex-col items-center gap-2" :class="hideHeader ? 'top-2' : 'top-[42px]'">
      <CopyModeBanner v-if="inCopyMode && copyModeBanner" @exit="exitCopyMode" />
      <AppScrollConversationButton v-if="offersConversation" @open="openConversation" />
    </div>
    <Transition
      enter-active-class="transition-opacity duration-200 ease-[ease]"
      leave-active-class="transition-opacity duration-200 ease-[ease]"
      enter-from-class="opacity-0"
      leave-to-class="opacity-0"
    >
      <div
        v-if="dropHint"
        class="pointer-events-none absolute bottom-3 left-1/2 z-20 flex max-w-[min(90%,560px)] -translate-x-1/2 items-center gap-2 rounded-lg border-2 border-[#c98a00] bg-[#ffd54a] px-4 py-2.5 font-sans text-[13px] font-semibold leading-[1.4] text-[#1a1a2e] shadow-[0_4px_16px_rgba(0,0,0,0.45)]"
        role="status"
      >
        <span class="material-symbols-outlined shrink-0 text-[18px]" aria-hidden="true">{{ dropHintIcon }}</span>
        <span>{{ dropHintText }}</span>
      </div>
    </Transition>
    <!-- A whole file is being sent, which on a large one is long enough that an unchanged
         screen reads as a drop that did nothing. -->
    <div
      v-if="dropUploading"
      class="pointer-events-none absolute bottom-3 left-1/2 z-20 flex max-w-[min(90%,560px)] -translate-x-1/2 items-center gap-2 rounded-lg border border-border bg-panel px-4 py-2.5 font-sans text-[13px] leading-[1.4] text-fg shadow-[0_4px_16px_rgba(0,0,0,0.45)]"
      role="status"
    >
      <span class="material-symbols-outlined shrink-0 text-[18px]" aria-hidden="true">upload</span>
      <span>{{ dropUploadingText }}</span>
    </div>
  </div>
</template>
