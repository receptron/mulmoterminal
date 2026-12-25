<script setup lang="ts">
/* eslint-disable max-lines -- CellLaunchForm is ~600 lines, pre-existing (see #1423) */
import { computed, nextTick, onMounted, onUnmounted, ref, useId, watch } from "vue";
import { useDirColors, useDirIcons, useDirPriorities } from "../composables/useDirConfig";
import DirIcon from "./DirIcon.vue";
import { useResumableSessions, useDirScripts, useDirWorktrees, type ResumableSession, type Worktree } from "../composables/useDirLists";
import { useMcpToolGroups } from "../composables/useMcpToolGroups";
import { orderByDirPriority } from "../../common/dirPriorityOrder";
import { CHIP_IDLE, CHIP_RUNNING, CHIP_DOT_RUNNING } from "./dirChipColor";
import { relativeTime as relativeTimeFrom } from "./cellDisplay";
import { agentPickerOptions } from "./agentPicker";
import { filterResumable, RESUME_FILTER_MIN_ROWS } from "./resumeFilter";
import { usePresetChipFilter } from "../composables/usePresetChipFilter";
import { useI18n } from "vue-i18n";
import { useAgentAvailability } from "../composables/useAgentAvailability";
import type { AgentUnavailableReason } from "../../common/agentAvailability";
import { worktreeAction } from "../../common/worktreeSession";
import { isSameDirPath } from "../../common/dirPathKey";
import { TOOL_GROUPS, groupOfTool, toolGroupServerId, toolsInGroup, type ToolGroup } from "../../common/toolGroups";
import { pickAlwaysOnToolGroups } from "../../common/alwaysOnToolGroups";
import { customAgentIdOf, type AgentPick, type CustomAgent } from "../../common/customAgents";
import { pickCarriesFullGuiMcp } from "../../common/guiMcpAgents";
import { agentBadge, isTerminalAgent, type TerminalAgent } from "../../common/sessionAgent";
import { launchChips, type CwdPreset, type LaunchChip } from "./presets";
import type { Launcher, LaunchPick } from "./launchers";
import type { LaunchChoice } from "./wsUrl";
import type { RunCommand } from "./runCommand";
import type { ResumeRequest } from "./resumeRequest";
import LaunchChipList from "./LaunchChipList.vue";
import AgentMark from "./AgentMark.vue";
import ModelPicker from "./ModelPicker.vue";
import AccountPicker from "./AccountPicker.vue";
import { accountLabel, accountsForAgent, type AgentAccount } from "../../common/agentAccounts";
import { LAUNCH_ROW } from "./launchFormClasses";
import { jsonBody } from "../jsonBody";
import { isRecord } from "../../common/isRecord";
import { filePickerOpen, pickPaths } from "../composables/pickPaths";
import { remoteServer } from "../composables/remoteServer";
import { useBusyAction } from "../composables/useBusyAction";
import { useSessionStop } from "../composables/useSessionStop";
import { worktreeRequestFailure } from "./cellChromeRules";
import { fetchWithTimeout, SLOW_COMMAND_TIMEOUT_MS } from "../utils/fetchWithTimeout";
import { isRequestTimeout } from "../utils/requestTimeout";
import { onScreenNow, type OnScreen } from "../composables/onScreen";
import { useDirSuggest } from "../composables/useDirSuggest";
import { useMissingDir, type StartInDir } from "../composables/useMissingDir";
import { missingDirMode } from "../composables/missingDirMode";
import { isImeConfirming } from "../composables/imeComposition";
import type { MissingDirChoice as MissingDirAnswer } from "../../common/missingDir";
import MissingDirChoice from "./MissingDirChoice.vue";
import { dirSuggestKeyAction, type DirSuggestKey } from "./dirSuggestKeys";

// What an EMPTY grid cell shows: pick a directory, pick what to run in it, and start — or resume
// a session that already exists there, run one of its scripts, or isolate the work in a worktree.
// Mounted only while the cell is empty (TerminalCell renders it under `v-else`), so launching
// unmounts it and closing the session mounts a fresh one.
//
// Three things it decides outlive it and therefore belong to the CELL, arriving here as props:
// the directory field, the Agent Picker's choice, and the model choice.

// Existing sessions, scripts and worktrees are re-read whenever the directory changes; typing is
// debounced so a path is not fetched letter by letter.
const DIR_RELOAD_DEBOUNCE_MS = 300;

const props = defineProps<{
  dir: string;
  // What the Agent Picker currently has selected: a built-in ("claude" … "shell") or
  // `custom:<id>` for one of the user's own (common/customAgents.ts).
  agent: AgentPick;
  // The user's own ways of starting Claude Code, which the picker offers beside the built-ins.
  customAgents?: CustomAgent[] | undefined;
  choice: LaunchChoice | null;
  // Second logins (#2215) and which one a new session starts on — null for the default login.
  accounts?: AgentAccount[] | undefined;
  account?: string | null | undefined;
  defaultCwd: string | null;
  presets: CwdPreset[];
  // The saved directories could not be READ — /api/config failed and the retries gave up. The
  // chip row is empty for a reason the user cannot otherwise see, so it says so instead of
  // looking like a user who has opened nothing.
  configUnavailable?: boolean | undefined;
  // Configured launch commands (shell/codex/…) offered next to Claude in this launcher.
  launchers?: Launcher[] | undefined;
  // Session ids open in other grid cells. Resuming one of them would detach that cell, so those
  // rows are flagged and refused. The server's own `attached` sees more than this (another tab,
  // another process); this stays because an older server sends no such field.
  openSessionIds?: string[] | undefined;
  // Dirs with a running session in another cell, so a preset chip whose dir is in use is tinted.
  openCwds?: string[] | undefined;
  // An added (not the sole entry) launcher: show a close button to dismiss it before launching.
  cancellable?: boolean | undefined;
}>();

const emit = defineEmits<{
  // `update:dir`: the field's new path. `remove-preset`: the path to drop from the shared list.
  (e: "update:dir" | "remove-preset", value: string): void;
  (e: "update:agent", value: AgentPick): void;
  (e: "update:choice", value: LaunchChoice | null): void;
  // `update:account`: the account a new session starts on, null for the default login (#2215).
  // `start`: start what the Agent Picker picked, in this dir. EVERY launch in this form goes through
  // here — the dir field, a preset chip and a worktree alike — so the cell decides once what the
  // picked agent means (a shell replaces the cell; an agent runs in it).
  // `asked` is the screen when it was asked for, where that was before a wait.
  (e: "start", value: string | null, asked?: OnScreen): void;
  (e: "update:account", value: string | null): void;
  // Attach to an existing session, in the cwd its row was listed for. `agent` says which endpoint
  // that session speaks — a worktree row reads it off the session it found, a resume row is one of
  // the picked agent's own conversations (#1417). Resuming a codex conversation as Claude would
  // connect the wrong endpoint to a live id, so neither row may leave it out.
  // `account` is the login the row was found under, so the cell can say so; the server keeps the
  // session on that login whatever is sent.
  (e: "resume", value: ResumeRequest, asked?: OnScreen): void;
  (e: "run", value: RunCommand): void;
  (e: "launch", value: LaunchPick, asked?: OnScreen): void;
  // `retry-config`: read the config again after it could not be read at all — the button on the
  // notice below. The shell owns the read; this only asks for another one.
  (e: "close" | "retry-config"): void;
}>();

// An empty field means the server's workspace default — the placeholder is a hint, not a value.
const dirFor = (value: string): string | null => value.trim() || props.defaultCwd;
const targetDir = computed(() => dirFor(props.dir));

// The agent-only parts of the form: a shell takes no model, registers no MCP servers, and is not
// what the worktree row starts.
const launchesAgent = computed(() => props.agent !== "shell");

// The options the picker shows. A custom agent is one of them, so the row grows with the user's
// config rather than being a fixed four.
const pickerOptions = computed(() => agentPickerOptions(props.customAgents ?? []));
const { t } = useI18n();
const { unavailableAgents } = useAgentAvailability();

// A custom agent runs Claude Code, so everything keyed on "is this a Claude session" — the model
// picker below, and nothing else — has to say yes for it too. Asked of the PICK rather than of a
// resolved agent name, which is the same rule the model picker already followed for Shell.
const launchesClaude = computed(() => props.agent === "claude" || customAgentIdOf(props.agent) !== null);

// The mark each picker option wears. Every built-in agent has one drawn for it
// (AgentMark.vue) — the same mark the rate-limit gauge uses, so an agent looks the same wherever
// it is named. The other two options are not agents and get a Material Symbol instead: Shell is a
// plain terminal, and a CUSTOM agent gets `tune` rather than Claude's burst, because it runs
// Claude Code through a command of the user's own and must not be mistaken for the Claude row.
// Narrowed here rather than in the template: the mark is a TerminalAgent and the picker's own type
// is the wider AgentPick, so resolving it once per option keeps the template free of an assertion.
const markedOptions = computed(() =>
  pickerOptions.value.map((option) => ({
    ...option,
    mark: isTerminalAgent(option.agent) ? option.agent : null,
    symbol: option.agent === "shell" ? "terminal" : "tune",
    unavailable: isTerminalAgent(option.agent) && unavailableAgents.value.has(option.agent),
  })),
);

// An agent this machine cannot start stays PICKABLE, dimmed (#2230): picking it is how its install
// guide is reached, since a disabled option can hold no link. What it cannot do is START — every
// path below that launches the picked agent goes through startAt.
const blockedAgent = computed(() => (isTerminalAgent(props.agent) ? (unavailableAgents.value.get(props.agent) ?? null) : null));

const REASON_MESSAGE: Record<AgentUnavailableReason, string> = {
  missing: "launch.agentUnavailable.missing",
  "no-such-path": "launch.agentUnavailable.noSuchPath",
  "not-executable": "launch.agentUnavailable.notExecutable",
};

const blockedNotice = computed(() => {
  const blocked = blockedAgent.value;
  if (!blocked) return null;
  const label = pickerOptions.value.find((option) => option.agent === blocked.agent)?.label ?? blocked.agent;
  return t(REASON_MESSAGE[blocked.reason], { agent: label });
});

const startAt = (path: string | null, asked?: OnScreen): void => {
  if (!blockedAgent.value) emit("start", path, asked);
};

// v-model over a prop the cell owns: typing reports the new path up, and the field shows what
// comes back down.
const dirField = computed({
  get: () => props.dir,
  set: (value: string) => emit("update:dir", value),
});

// Each recent-dir chip wears its directory's configured colour, so picking one is the same visual
// decision as finding its cell in the grid. The subscriptions are dropped when this form unmounts
// (useDirConfig disposes with the scope), which is also the moment the chips leave the screen.
// Chips follow the same rank the grid sorts by, so a project sits in the same place on both
// screens. The stored list stays most-recently-used (recordPreset depends on that) — only the
// display is reordered, which is also what keeps unranked directories where they were.
const { priorities: presetPriorities } = useDirPriorities(computed(() => props.presets.map((p) => p.path)));
// The workspace rides in front, whether or not it was ever recorded as a recent dir — it is the one
// directory where every GUI tool is reachable, so it must be one click away (see launchChips).
//
// Declared BEFORE the colours below, which subscribe eagerly: reading `chips` from above its own
// `const` is a temporal-dead-zone throw at mount, not a lint nit.
const chips = computed(() =>
  launchChips(
    orderByDirPriority(props.presets, (p) => p.path, presetPriorities.value),
    props.defaultCwd,
  ),
);
// The workspace is coloured like any other directory — it has a `.mulmoterminal.json` too, and the
// stripe means the same thing there as everywhere else.
const presetPaths = computed(() => chips.value.map((p) => p.path));

// What the person typed to narrow the chips, and the chips it leaves.
const { presetQuery, showPresetFilter, shownChips, onPresetFilterInput, onPresetFilterEscape } = usePresetChipFilter(chips);
const { colors: presetColors } = useDirColors(presetPaths);
const { icons: presetIcons } = useDirIcons(presetPaths);

// A preset dir that already has a running session in another cell — the launcher tints its chip
// so the user can tell it's in use before double-launching there.
const runningCwds = computed(() => new Set(props.openCwds ?? []));
const isCwdRunning = (path: string): boolean => runningCwds.value.has(path);

const { value: resumable, loading: resumableLoading, forget: forgetResumable, load: loadResumable } = useResumableSessions();
const { value: scriptList, loading: scriptsLoading, forget: forgetScripts, load: loadScripts } = useDirScripts();
const { value: worktreeList, loading: worktreesLoading, forget: forgetWorktrees, load: loadWorktrees } = useDirWorktrees();

// One row for the three, not one skeleton each: after the reset there is nothing clickable left to
// mislabel, so its job is only to say why the space below is empty — and a per-section placeholder
// would have to invent headings for sections this directory may not have at all (no git repo, no
// worktree section).
const dirListsLoading = computed(() => resumableLoading.value || scriptsLoading.value || worktreesLoading.value);

// A worktree can be launched into without touching its row: pasted into the field, or reached by a
// preset chip (launching in one records it as a recent directory, so worktree paths DO become
// chips). The one-session rule has to hold on every way in, not just the nearest one.
//
// This is the EXPLANATION, not the guarantee — the server refuses the spawn whatever the client
// believes (session/credentials/worktree-session-limit.ts), which is what covers a symlinked path and a chip
// pointing into a repo whose worktree list was never fetched. Here the job is only to grey the
// control out before the click, so the comparison folds the spellings a person types.
//
// The list is the repo's: `git worktree list` reports the main tree first, so it is the same set
// whether the field holds the repo or one of its worktrees.
const worktreeAt = (dir: string | null) => worktreeList.value.worktrees.find((w) => isSameDirPath(w.path, dir))?.session;

// A shell is not an agent session — the limit is on agents editing one working tree, and
// dir-session.ts leaves shells out of the answer for the same reason.
const takenWorktreeAt = (dir: string | null): string | null => {
  const session = launchesAgent.value ? worktreeAt(dir) : null;
  // The same two sentences as worktreeLimitReason, which the server also returns; said here in the UI's language.
  if (!session) return null;
  return t(session.attached ? "tips.launch.worktreeOpenElsewhere" : "tips.launch.worktreeHasSession");
};

// An empty field is the workspace default and needs no asking. A typed path is checked even when
// Enter beats the idle timer, so a mistyped directory is caught here rather than refused by the
// server after a cell has already opened for it.
const dirSuggest = useDirSuggest(() => props.dir);
const { suggestions: dirSuggestions, missing: dirMissing } = dirSuggest;

// The check opens a gap a synchronous launch never had: a second Enter during it would start a
// second session, and text typed during it would be launched under the answer for the old text.
const launchCheckPending = ref(false);
const { waiting: missingDirWaiting, creating: creatingDir, problem: missingDirProblem, ...missingDir } = useMissingDir(() => props.dir, dirSuggest.ask);
const startInTargetDir = async (start: StartInDir): Promise<void> => {
  if (launchCheckPending.value) return;
  const typed = props.dir;
  const stillWanted = missingDir.sinceNow();
  const keyboardAt = document.activeElement;
  launchCheckPending.value = true;
  const asked = onScreenNow();
  try {
    const launchable = !typed.trim() || (await dirSuggest.confirmLaunchable(typed));
    if (!stillWanted()) return;
    // The body has it when the pressed button was disabled for the check.
    const keyboardStayed = [keyboardAt, document.body].includes(document.activeElement);
    if (launchable) start(asked);
    else await missingDir.open({ path: typed, start, asked, keyboardStayed });
  } finally {
    launchCheckPending.value = false;
  }
};

const startHere = async (): Promise<void> => {
  const path = targetDir.value;
  if (takenWorktreeAt(path) || blockedAgent.value) return;
  await startInTargetDir((asked) => startAt(path, asked));
};

// One press is one action. Held, an Enter would answer the question it had just opened, or start again
// in the folder a failed `git init` had left behind. One that accepts an IME candidate is part of the typing.
function ignoreUnmeantEnter(event: KeyboardEvent): void {
  if (event.repeat) event.preventDefault();
  if (event.repeat || isImeConfirming(event)) event.stopPropagation();
}

const missingDirNotice = computed(() => t(`missingDir.notice.${missingDirMode.value}`));
const dirInput = ref<HTMLInputElement | null>(null);
// The answered buttons are gone, and the keyboard with them, when the form is still here afterwards.
async function answerMissingDir(choice: MissingDirAnswer, remember: boolean): Promise<void> {
  await missingDir.choose(choice, remember);
  await nextTick();
  if (document.activeElement === document.body) dirInput.value?.focus();
}

const dirSuggestListId = `cell-dir-suggestions-${useId()}`;
// The checkbox's aria-label names the server, which replaces the label's text as its name; the visible
// explanation reaches a screen reader as its description instead. Per instance: several forms can be open.
const mcpGroupTextIdPrefix = `cell-mcp-text-${useId()}`;
const mcpGroupTextId = (group: ToolGroup): string => `${mcpGroupTextIdPrefix}-${group}`;
const dirFieldFocused = ref(false);
const highlightedSuggestion = ref(-1);
watch(dirSuggestions, () => (highlightedSuggestion.value = -1));
const suggestionsOpen = computed(() => dirFieldFocused.value && dirSuggestions.value.length > 0);
const suggestionName = (suggestion: string): string => suggestion.slice(Math.max(suggestion.lastIndexOf("/"), suggestion.lastIndexOf("\\")) + 1);

// The trailing separator is what makes the next level the thing being completed, so it is asked
// for at once instead of after another idle second.
function acceptSuggestion(index: number): void {
  const picked = dirSuggestions.value[index];
  if (picked === undefined) return;
  const next = `${picked}/`;
  emit("update:dir", next);
  void dirSuggest.ask(next);
}

// The key arrives named by the template's modifier rather than read off `event.key`, whose
// spelling differs between a browser and a synthetic event. stopPropagation on the keys the list
// consumes: the launch panel closes on a window-level Escape, and closing the list must not close
// the panel with it.
function onDirKey(key: DirSuggestKey, event: KeyboardEvent): void {
  if (event.isComposing) return;
  const action = dirSuggestKeyAction(key, highlightedSuggestion.value, suggestionsOpen.value ? dirSuggestions.value.length : 0);
  if (action.kind !== "none") {
    event.preventDefault();
    event.stopPropagation();
  }
  if (action.kind === "move") highlightedSuggestion.value = action.index;
  else if (action.kind === "accept") acceptSuggestion(action.index);
  else if (action.kind === "close") dirSuggest.dismiss();
  else if (key === "Enter") {
    // The question can open within this key press, and its button would take the rest of it as a click.
    event.preventDefault();
    void startHere();
  }
}

const {
  dir: mcpGroupDir,
  enabled: mcpGroupEnabled,
  busy: mcpGroupBusy,
  failed: mcpGroupFailed,
  forget: forgetMcpGroups,
  load: loadMcpGroups,
  apply: applyMcpGroup,
  syncInto: syncMcpGroupsInto,
} = useMcpToolGroups();

// WHOSE past conversations the resume list shows: the agent the picker has selected, because each
// agent keeps its history in its own store and only that store can be resumed by that agent
// (#1417). A custom agent runs Claude Code, so it takes Claude's — the same reason `launchesClaude`
// gives the model picker. Shell has none: null, and the section is not rendered at all.
const listAgent = computed<TerminalAgent | null>(() => {
  if (launchesClaude.value) return "claude";
  // NARROWED, not asserted: `AgentPick` also spells Shell and `custom:<id>`, and the one thing this
  // must never do is name an agent that has no history to list. Anything that is not one of the
  // no agent lands on null, which is the same answer Shell gets — no route asked, no section.
  return isTerminalAgent(props.agent) ? props.agent : null;
});

// The accounts the picked agent can start on (#2215): Claude's for a custom agent too, since that
// is what it runs — the same `listAgent` the resume list is keyed on. None → no picker at all.
const accountChoices = computed(() => accountsForAgent(props.accounts ?? [], listAgent.value));

// A pick that belongs to another agent (the picker moved from Codex to Claude) is dropped rather
// than carried: sending it would name an account the server does not bind for this agent, and the
// select would show "Default login" while the cell held something else.
watch(accountChoices, (choices) => {
  if (props.account && !choices.some((account) => account.id === props.account)) emit("update:account", null);
});

// How the section says whose conversations these are. Claude's keeps the original wording — it is
// the default, and naming it would put a label on the list nearly everyone sees — while the others
// must say it: every list but claude's is newer than this surface, and a row that resumes as codex looks exactly
// like a row that resumes as claude.
const resumeHeading = computed(() => {
  const badge = agentBadge(listAgent.value);
  return badge ? `or resume a ${badge.full} conversation here` : "or resume here";
});

// What the person typed to narrow the resume list. It belongs to the list on show, so a different
// directory or agent starts it blank; a reload of the same list (after a stop) keeps it.
const resumeQuery = ref("");
const showResumeFilter = computed(() => resumable.value.sessions.length >= RESUME_FILTER_MIN_ROWS);
// Only while the box is on show: a list that shrank under the minimum has no box to clear a query with.
const shownResumable = computed(() => filterResumable(resumable.value.sessions, showResumeFilter.value ? resumeQuery.value : ""));
watch([targetDir, listAgent], () => (resumeQuery.value = ""));

// Everything this form offers is per-directory, so they are read as one.
function loadForDir(dir: string | null, agent: TerminalAgent | null): void {
  // A null dir is what `load` already takes to mean "nothing to list": for Shell that empties the
  // list and clears the loading flag, which is what the section's absence has to be built on —
  // `forget` would leave it loading forever.
  void loadResumable(agent === null ? null : dir, agent ?? "claude");
  void loadScripts(dir);
  void loadWorktrees(dir);
  void loadMcpGroups(dir);
}

// …and dropped as one, the moment the field stops naming the directory they describe. Everything
// here is offered under whatever the field now says, so a row that outlives the change is an offer
// to open a session in a directory the form is no longer pointed at (#1372).
function forgetForDir(): void {
  forgetResumable();
  forgetScripts();
  forgetWorktrees();
  forgetMcpGroups();
  // The failure belongs to the repository it was refused in — "no such branch: main" said under a
  // directory that has one is a sentence about somewhere else.
  worktreeError.value = null;
}
onMounted(() => loadForDir(targetDir.value, listAgent.value));

// A programmatic dir change (fillDir) loads the lists immediately, so the watch below must skip
// the debounced reload it would otherwise ALSO fire — or every preset click / folder pick would
// fetch the lists twice.
let skipDirWatch = false;
let reloadTimer: ReturnType<typeof setTimeout> | null = null;

// The AGENT is watched alongside the directory, and for the same reason: the resume rows belong to
// one agent's history as much as to one directory, so rows fetched under Codex must not stand under
// Claude while the replacement is in flight (#1372's rule, in a second dimension). A picker click
// is not typing, so it reloads immediately rather than through the debounce.
// Only the resume list: scripts, worktrees and the tool-group switches belong to the DIRECTORY and
// are the same whichever agent is picked, so re-reading them here would be work with no answer to
// show for it.
watch(listAgent, (agent) => {
  forgetResumable();
  void loadResumable(agent === null ? null : targetDir.value, agent ?? "claude");
});

watch([() => props.dir, () => props.defaultCwd], () => {
  // Cancel any pending debounced reload FIRST — whether we skip (a fillDir just loaded
  // immediately) or reschedule (typing), a stale timer from a prior change (e.g. a type then a
  // preset click) must not fire a duplicate load afterwards.
  if (reloadTimer) clearTimeout(reloadTimer);
  if (skipDirWatch) {
    skipDirWatch = false;
    return;
  }
  // The lists and the tool-group switches belong to a directory, and this one just stopped being
  // it. They go as soon as the field changes rather than when the reload finally answers: a flip
  // must not land on the directory the user has typed their way off, and a resume row must not be
  // clickable under a directory it has nothing to do with. The reload below puts back the new
  // directory's own.
  forgetForDir();
  reloadTimer = setTimeout(() => loadForDir(targetDir.value, listAgent.value), DIR_RELOAD_DEBOUNCE_MS);
});
onUnmounted(() => {
  if (reloadTimer) clearTimeout(reloadTimer);
});

// The chip's main click (and the folder picker): fill the field WITHOUT launching, and refresh the
// resume / script / worktree lists for that dir so the user can pick a session to resume — or
// start fresh — instead of launching immediately.
function fillDir(path: string): void {
  // Set the skip only when the value actually changes (so the watch will fire and consume it) — a
  // same-value click doesn't fire the watch and would leave a stale flag that swallows the next
  // real reload.
  if (props.dir !== path) skipDirWatch = true;
  emit("update:dir", path);
  // The prop only comes back down on the next render, so the lists are asked for the picked path
  // rather than for the field's current (still previous) value.
  loadForDir(dirFor(path), listAgent.value);
}

// The folder button: the browser can't open a native folder chooser, so the local server does
// (POST /api/pick-file { directory: true }). Fill the Working-directory field with the pick.
// A host with no dialog at all says so under the field — typing the path still works, and that
// is only discoverable if the button explains itself instead of doing nothing (#1447).
const pickError = ref<string | null>(null);
async function pickDir(): Promise<void> {
  const { paths, error } = await pickPaths({ directory: true });
  pickError.value = error;
  const dir = paths[0];
  if (dir) fillDir(dir);
}

// The chip's launch button: a one-click quick launch — fill the field and jump straight into a
// fresh session in that dir. A chip on a worktree somebody is in fills the field without
// launching, so the reason lands under it rather than nothing happening.
function selectPreset(p: CwdPreset): void {
  if (takenWorktreeAt(p.path)) return fillDir(p.path);
  emit("update:dir", p.path);
  startAt(p.path);
}

// The hover on the chip's main (fill-the-field) half. The workspace says what makes it worth
// picking, because nothing else on screen does: it is the one directory where a session reaches
// every GUI tool, and the icon alone cannot say that.
const chipTitle = (p: LaunchChip): string => {
  const running = isCwdRunning(p.path);
  if (p.isWorkspace) return t(running ? "tips.launch.chipWorkspaceRunning" : "tips.launch.chipWorkspace", { path: p.path });
  return running ? t("tips.launch.chipRunning", { path: p.path }) : p.path;
};

const chipLaunchTitle = (p: CwdPreset): string => {
  const taken = takenWorktreeAt(p.path);
  if (taken) return taken;
  return isCwdRunning(p.path) ? t("tips.launch.runningElsewhere", { name: p.path }) : t("tips.launch.launchIn", { name: p.path });
};

// The same three states as the hover, said with the LABEL rather than the path — the hover can
// afford a full path and a screen reader cannot. It has to carry the refusal too, or the one user
// who cannot see the greyed-out field below is told the click launches a terminal when it does not
// (raised by CodeRabbit on #1208).
// What a chip is CALLED out loud. Every other chip's label IS its directory, so speaking the label
// says where it goes; the workspace's label names a role instead, so the spoken form adds the path
// the sighted user reads off the hover.
const chipSpokenName = (p: LaunchChip): string => (p.isWorkspace ? t("tips.launch.workspaceSpoken", { path: p.path }) : p.label);

// The main half's spoken name. Whole sentences appended, never a sentence built from fragments.
const chipFillLabel = (p: LaunchChip): string =>
  [
    t("tips.launch.chipFill", { name: chipSpokenName(p) }),
    isCwdRunning(p.path) ? t("tips.launch.chipFillRunning") : "",
    p.isWorkspace ? t("tips.launch.chipFillWorkspace") : "",
  ].join("");

const chipLaunchLabel = (p: LaunchChip): string => {
  const taken = takenWorktreeAt(p.path);
  const name = chipSpokenName(p);
  if (taken) return t("tips.launch.launchRefused", { name, reason: taken });
  return isCwdRunning(p.path) ? t("tips.launch.runningElsewhere", { name }) : t("tips.launch.launchIn", { name });
};

// Launch a configured program (shell/codex/…) in this cell's chosen dir. The parent turns the
// empty cell into a persistent launcher cell (index is the server allowlist position).
function launchProgram(index: number): void {
  const launcher = props.launchers?.[index];
  const pick = launcher && { launcher: { index, label: launcher.label }, cwd: targetDir.value };
  if (pick) void startInTargetDir((asked) => emit("launch", pick, asked));
}

// Not while the list is loading: a remembered chip names a script by an index that an edit to
// script.json may have given to another one.
const scriptChips = computed(() => (scriptsLoading.value ? [] : scriptList.value.scripts).map((s) => ({ key: s.index, label: s.label, title: s.command })));
const launcherChips = computed(() => (props.launchers ?? []).map((l) => ({ key: l.label, label: l.label, title: l.command })));

function runScript(index: number): void {
  const script = scriptList.value.scripts[index];
  if (script) emit("run", { source: "script", index: script.index, label: script.label, cwd: scriptList.value.cwd ?? targetDir.value });
}

// A session somebody is holding — a cell in this grid, a second browser tab, a second
// mulmoterminal process. Opening it here would detach whoever has it (the server supersedes the
// prior socket, and a second process ends up fighting over the tmux window size), so the row is
// refused rather than confirmed away.
//
// `attached` is the server's answer and the only one that sees the other two cases; the grid's own
// list still counts, because a server that predates the field says nothing at all (#1207).
const sessionBusy = (s: ResumableSession): boolean => s.attached === true || (props.openSessionIds ?? []).includes(s.id);

function resume(s: ResumableSession): void {
  // Not while its own stop is in flight (CodeRabbit on #1474): the two race, and the order that
  // loses leaves the cell attached to a session the terminate then kills — a terminal that dies on
  // arrival, with nothing saying why. Guarded here as well as on the button, because the row is
  // also reachable by keyboard.
  if (sessionBusy(s) || stopping.value === s.id || listAgent.value === null) return;
  // Use the cwd those rows were fetched for, not the (possibly-changed) input.
  //
  // The AGENT travels too, now that the row can be one of codex's / agy's / grok's own
  // conversations: the cell must connect the endpoint that WROTE the conversation, and a codex
  // rollout id resumed as Claude is a live id on the wrong endpoint. It was safe to leave out
  // while every row here was Claude's; it is not any more.
  //
  // A row that is still RUNNING is picked up under the key it runs under, not the row's own id.
  // For codex/agy/muse the two differ — the row is the agent's conversation id, the running tmux
  // session is keyed by whatever MulmoTerminal minted at spawn — and resuming by the row's id
  // starts a SECOND backend on a conversation that already has one; the two then trade the view on
  // every cold reconnect (#1533). The surviving key reattaches the process that is already there,
  // which is what "resume it here" on the badge promises. For Claude and grok the key IS the row's
  // id, so this changes nothing there.
  emit("resume", { id: s.runningKey ?? s.id, cwd: resumable.value.cwd ?? targetDir.value, agent: listAgent.value, account: s.account ?? null });
}

// A conversation whose session is still RUNNING with nobody attached — what a server restart leaves
// behind, and what the launcher had no way to show or end (#1467). Only these get the stop button:
// a row somebody IS holding belongs to that terminal's own close button, and ending it from another
// cell's launch form is an accident with no undo.
const stoppable = (s: ResumableSession): boolean => !sessionBusy(s) && typeof s.runningKey === "string";

const { stopping, stopSession } = useSessionStop(() => loadResumable(resumable.value.cwd ?? targetDir.value, listAgent.value ?? "claude"));

const relativeTime = (ms: number): string => relativeTimeFrom(ms, Date.now());

// What the switch actually does, spelled out for the hover: the MCP SERVER ID it registers and
// the tools that id brings with it. The row's visible label can only name the group, and the
// group name alone ("render", "data") does not say which server appears in `claude mcp list`
// nor what the agent gains — that is exactly what a user checking the box wants to know.
// Derived from toolGroups.ts rather than written out, so a tool added to a group shows up here
// without a second edit (the Canvas empty state names them the same way).
const mcpGroupTitle = (group: ToolGroup): string => t("tips.launch.mcpGroup", { server: toolGroupServerId(group), tools: toolsInGroup(group).join(", ") });

// The last write's error for this group, if it failed. One accessor for both the branch that
// shows "failed" and the hover that carries the message, so the two cannot disagree about
// whether there is one — the alternative asserts in the hover what the branch already decided.
const mcpGroupFailure = (group: ToolGroup): string | undefined => mcpGroupFailed.value[group] ?? undefined;

// Is the launch pointed at the workspace? On its own this decides only the WORKTREE row below —
// whether the four MCP switches have anything to offer takes the AGENT as well, which is
// `workspaceGivesEveryTool` right underneath (an agy or grok session in the workspace is handed
// nothing at spawn, so the switches are its only route to a GUI tool and must stay).
//
// Asked of the directory the launch will USE, not of the field: an empty field means the workspace
// (see dirFor), which is exactly the case a comparison against the raw input would miss.
const inWorkspace = computed(() => isSameDirPath(targetDir.value, props.defaultCwd));

// The workspace answers "every tool automatically" only for an agent that can RECEIVE a per-spawn
// config — the directory alone is not enough. Antigravity, grok, muse and cursor take what the
// DIRECTORY registered wherever they run (agy, grok and cursor from a file in it, muse through a
// machine-wide plugin narrowed per session), and telling them otherwise here both stated something
// untrue and hid the toggles that were their only way to register anything (#1423).
//
// Kept apart from `inWorkspace` rather than folded into it: the worktree row below asks the
// directory question and only that, and the two would have drifted the moment either changed.
const workspaceGivesEveryTool = computed(() => inWorkspace.value && pickCarriesFullGuiMcp(props.agent, props.customAgents ?? []));

// A group this agent is handed at every spawn (#3858), minus ALWAYS_ON_WITHHELD_TOOLS. Its row stays a
// switch, because registering the group is still how a folder gets those withheld tools.
const alwaysOnGroups = computed(() => pickAlwaysOnToolGroups(props.agent, props.customAgents ?? []));
const isAlwaysOnGroup = (group: ToolGroup): boolean => alwaysOnGroups.value.includes(group);
// The group a plain switch turns presentBrep on with: its row has to say so, since only an always-on
// row gets the separate presentBrep switch that states the risk.
const BREP_GROUP = groupOfTool("presentBrep");

// What "all of them" covers, named so the statement is checkable rather than a claim. Derived from
// TOOL_GROUPS so adding a group needs no second edit here, the same rule mcpGroupTitle follows.
const allToolGroupNames = computed(() => TOOL_GROUPS.map((group) => t(`launch.mcpGroups.${group}.title`)).join(", "));

const worktreeTask = ref("");

// Every worktree control in this section shares one guard, because they all shell out to git in one
// repository and a second command contends on its index lock. `worktreeBusy` names the control that
// was actually pressed, so that one spins while the others are merely held (#1549).
const { busy: worktreeBusy, run: runWorktreeAction } = useBusyAction();
const CREATE_KEY = "create";
const openKey = (w: Worktree): string => `open:${w.path}`;
const removeKey = (w: Worktree): string => `remove:${w.path}`;

// Why the last worktree action failed. Held rather than swallowed: until #1549 a 500 from the
// create route showed nothing at all, so a missing base branch and a click that never registered
// looked identical — and the difference was only findable by reading the shipped bundle.
const worktreeError = ref<string | null>(null);

// Only if the form is STILL pointed at the repository the action was for. The directory field stays
// editable for the whole round trip, so a failure reported under whatever the user typed meanwhile
// is a sentence about somewhere else — #1372's rule, applied to the error line rather than the rows.
// A successful create deliberately does not ask: the worktree was made because it was asked for, and
// launching in it is the click being honoured, not a stale answer.
const reportWorktreeFailure = (repoDir: string | null, message: string): void => {
  if (isSameDirPath(targetDir.value, repoDir)) worktreeError.value = message;
};

// A timeout is NOT "could not reach the server": the request landed and git is still working, so the
// worktree may well appear a moment later. Saying otherwise sends the user to look at their network.
// Reachable — SLOW_COMMAND_TIMEOUT_MS is 60s, and a checkout large enough to make this bug worth
// fixing is a checkout that can exceed it.
const errorText = (e: unknown): string => (e instanceof Error ? e.message : String(e));

const requestFailureText = (e: unknown): string =>
  isRequestTimeout(e) || (e instanceof DOMException && e.name === "AbortError")
    ? "Timed out waiting for git — it may still finish. Re-select this directory to see."
    : `Could not reach the server: ${errorText(e)}`;

// Create a fresh worktree for the typed task and start the selected agent in it.
//
// Held for the whole round trip: `git worktree add` checks out the tree, which is seconds on a
// large repository, and the task field is only cleared once the answer lands — so without this the
// form is byte-identical to the one before the click and a second press makes `agent/<task>-2`.
async function createWorktreeAndLaunch(): Promise<void> {
  // Not worth cutting a branch for a session that will not start.
  if (blockedAgent.value) return;
  const repoDir = targetDir.value;
  const task = worktreeTask.value.trim();
  if (!repoDir || !task) return;
  await runWorktreeAction(CREATE_KEY, () => requestWorktree(repoDir, task));
}

async function requestWorktree(repoDir: string, task: string): Promise<void> {
  const asked = onScreenNow();
  worktreeError.value = null;
  try {
    const res = await fetchWithTimeout(
      "/api/worktrees/create",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ repoDir, task }),
      },
      SLOW_COMMAND_TIMEOUT_MS,
    );
    if (!res.ok) {
      // A refusal's body may not be JSON at all — a 403 from the origin guard is not — and the
      // STATUS is already an answer, so absorbing it into `{}` here loses nothing.
      reportWorktreeFailure(repoDir, worktreeRequestFailure(await jsonBody(res), res.status));
      return;
    }
    // On a 200 the BODY is the answer, so it must not be absorbed. `fetchWithTimeout` deliberately
    // keeps its deadline armed across the body, so an aborted read would become `{}` and be
    // reported as a worktree the server never made — for one that exists. Left to throw, it lands
    // on the timeout message below instead. This is the trap jsonBody's own doc names (#1300).
    const body: unknown = await res.json();
    const path = isRecord(body) ? body.path : undefined;
    // A 200 that still names no worktree is not one to launch in, and reporting it as one would
    // start the agent in whatever the field happens to say.
    if (typeof path !== "string") {
      reportWorktreeFailure(repoDir, "The server answered without a worktree path.");
      return;
    }
    worktreeTask.value = "";
    await syncMcpGroupsInto(path);
    startAt(path, asked);
  } catch (e) {
    reportWorktreeFailure(repoDir, requestFailureText(e));
  }
}

// One branch, one session: the row continues the worktree's session when it has one and nobody is
// holding it, and starts a fresh one only when it has none. See common/worktreeSession.ts.
//
// Guarded like the create above, and for a reason the row does not look like it has: the launcher
// waits on `syncMcpGroupsInto` first, which is up to four `claude mcp add` calls, and the row stays
// on screen for all of them.
const openWorktree = async (w: Worktree): Promise<void> => {
  const action = worktreeAction(w.session);
  if (action === "busy") return;
  await runWorktreeAction(openKey(w), async () => {
    const asked = onScreenNow();
    await syncMcpGroupsInto(w.path);
    if (action === "resume" && w.session) emit("resume", { id: w.session.id, cwd: w.path, agent: w.session.agent }, asked);
    else startAt(w.path, asked);
  });
};

// A row is not clickable while its worktree is open in another terminal, nor while ANY worktree
// action is in flight.
const worktreeRowHeld = (w: Worktree): boolean => worktreeAction(w.session) === "busy" || worktreeBusy.value !== null;

// The hover, which is where the three-way rule is actually readable — the row itself can only
// afford a word.
const worktreeTitle = (w: Worktree): string => {
  const where = w.branch ?? w.path;
  if (worktreeAction(w.session) === "busy") return t("tips.launch.worktreeBusy", { where });
  return worktreeAction(w.session) === "resume" ? t("tips.launch.worktreeResume", { where }) : t("tips.launch.worktreeStart", { where });
};

// Remove a managed worktree (＋ its branch). A dirty one is confirmed first so work is never
// discarded silently.
async function removeWorktree(w: Worktree): Promise<void> {
  const repoDir = targetDir.value;
  // Asked BEFORE the confirmation rather than left to `runWorktreeAction`: a dialog answered "yes"
  // for work that is then silently dropped is worse than a button that does not respond.
  if (worktreeBusy.value !== null) return;
  if (w.dirty && !window.confirm(`"${w.task}" has uncommitted changes. Discard and remove it?`)) return;
  await runWorktreeAction(removeKey(w), () => requestRemove(repoDir, w));
}

async function requestRemove(repoDir: string | null, w: Worktree): Promise<void> {
  worktreeError.value = null;
  try {
    const res = await fetchWithTimeout(
      "/api/worktrees/remove",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ repoDir, path: w.path, deleteBranch: true, force: w.dirty }),
      },
      SLOW_COMMAND_TIMEOUT_MS,
    );
    if (!res.ok) reportWorktreeFailure(repoDir, `${w.task}: ${worktreeRequestFailure(await jsonBody(res), res.status)}`);
    void loadWorktrees(targetDir.value);
  } catch (e) {
    reportWorktreeFailure(repoDir, requestFailureText(e));
  }
}
</script>

<template>
  <div
    data-testid="cell-launch"
    class="flex min-h-0 flex-1 flex-col items-center justify-start gap-2 overflow-y-auto p-4"
    @keydown.enter.capture="ignoreUnmeantEnter"
  >
    <button
      v-if="cancellable"
      type="button"
      data-testid="cell-launch-cancel"
      class="absolute right-1.5 top-1.5 inline-flex h-[26px] w-7 cursor-pointer items-center justify-center rounded-md border-none bg-transparent text-[16px] leading-none text-secondary hover:bg-[var(--err-hover-bg)] hover:text-err-text"
      :data-tip="t('tips.launch.cancel')"
      :aria-label="t('tips.launch.cancel')"
      @click="emit('close')"
    >
      <span class="material-symbols-outlined" aria-hidden="true">close</span>
    </button>
    <!-- Not a chip: a chip launches somewhere, and there is nowhere to launch here. It sits where
       the chips would be because that is the emptiness it explains. -->
    <p v-if="configUnavailable" data-testid="cell-config-unavailable" class="flex w-full items-center justify-center gap-1.5 text-[11px] opacity-70">
      <span class="material-symbols-outlined text-[13px]" aria-hidden="true">cloud_off</span>
      Couldn't reach the server, so your saved directories aren't listed.
      <button type="button" class="underline underline-offset-2 hover:opacity-100" @click="emit('retry-config')">Try again</button>
    </p>
    <!-- A control, so it takes the controls' width rather than the chips' (launchFormClasses). The
         panel's close button sits over the form's top-right corner, and this is the row that reaches
         it: the right padding keeps the box out from under it, so a click there places the caret. -->
    <div v-if="showPresetFilter" data-testid="cell-chip-filter-row" class="flex flex-col items-center gap-1.5" :class="[LAUNCH_ROW, { 'pr-8': cancellable }]">
      <input
        :value="presetQuery"
        data-testid="cell-chip-filter"
        class="w-full rounded-md border border-border bg-input px-2.5 py-[5px] font-sans text-[12px] text-fg focus:border-accent focus:outline-none"
        type="text"
        :placeholder="t('launch.presetFilterPlaceholder')"
        :aria-label="t('launch.presetFilterAria')"
        spellcheck="false"
        @input="onPresetFilterInput"
        @keydown.esc="onPresetFilterEscape"
      />
      <!-- The visible line is hidden from a screen reader, which hears the same words from the status
           region instead: a region mounted with its text already in it is not announced, so it stays
           mounted while the box is on show and only its text changes. -->
      <span v-if="shownChips.length === 0" data-testid="cell-chip-nomatch" class="font-sans text-[12px] text-dim" aria-hidden="true">{{
        t("launch.presetNoMatch")
      }}</span>
      <span data-testid="cell-chip-status" role="status" class="sr-only">{{ shownChips.length === 0 ? t("launch.presetNoMatch") : "" }}</span>
    </div>
    <div v-if="shownChips.length" class="flex w-full flex-wrap justify-center gap-1.5">
      <span
        v-for="p in shownChips"
        :key="p.label + p.path"
        data-testid="cell-chip"
        class="inline-flex items-stretch overflow-hidden rounded-[14px] border"
        :class="[{ 'is-running': isCwdRunning(p.path) }, isCwdRunning(p.path) ? CHIP_RUNNING : CHIP_IDLE]"
      >
        <!-- The directory's colour lives ONLY in this stripe; the chip's background and border
           mean "a session is running here" and nothing else. The two used to share both, at
           identical strengths, so a colour-coded directory read as running (#1106). Wider than
           it was, now that it carries the directory on its own. -->
        <span
          v-if="presetColors[p.path]"
          data-testid="cell-chip-color"
          class="w-[8px] flex-none"
          :style="{ background: presetColors[p.path] }"
          aria-hidden="true"
        />
        <button
          type="button"
          data-testid="cell-chip-main"
          class="cursor-pointer border-none bg-transparent px-2.5 py-1 font-sans text-[12px] hover:bg-hover hover:text-fg"
          :class="isCwdRunning(p.path) ? 'text-fg' : 'text-secondary'"
          :data-tip="chipTitle(p)"
          :aria-label="chipFillLabel(p)"
          @click="fillDir(p.path)"
        >
          <span
            v-if="isCwdRunning(p.path)"
            data-testid="cell-chip-dot"
            :class="`mr-[5px] inline-block h-1.5 w-1.5 rounded-full align-middle ${CHIP_DOT_RUNNING}`"
            aria-hidden="true"
          /><!-- The workspace is marked, not restyled: the chip's border and background already
               mean "a session is running here" (#1106), and a second meaning on the same two
               would put us back where that bug came from. -->
          <span v-if="p.isWorkspace" data-testid="cell-chip-workspace" class="material-symbols-outlined mr-[4px] text-[13px] align-middle" aria-hidden="true"
            >workspaces</span
          ><DirIcon :src="presetIcons[p.path]" :size="13" class="mr-[4px] inline-block align-middle" />{{ p.label }}
        </button>
        <button
          type="button"
          data-testid="cell-chip-launch"
          class="inline-flex cursor-pointer items-center border-0 border-l border-l-border bg-transparent px-[5px] text-secondary enabled:hover:bg-hover enabled:hover:text-fg disabled:cursor-default disabled:opacity-40"
          :disabled="!!blockedAgent"
          :data-tip="chipLaunchTitle(p)"
          :aria-label="chipLaunchLabel(p)"
          @click="selectPreset(p)"
        >
          <span class="material-symbols-outlined text-[14px]" aria-hidden="true">play_arrow</span>
        </button>
        <!-- No remove button on the workspace. It is not a recorded preset, so there is nothing to
             remove: dropping it would only make it reappear on the next render, and it is the one
             directory the launcher is supposed to always offer. -->
        <button
          v-if="!p.isWorkspace"
          type="button"
          data-testid="cell-chip-del"
          class="cursor-pointer border-0 border-l border-l-border bg-transparent px-[7px] text-[11px] text-secondary hover:bg-hover hover:text-[var(--danger,#e5484d)]"
          :data-tip="t('tips.launch.removeChip', { path: p.path })"
          :aria-label="t('tips.launch.removeChip', { path: p.path })"
          @click="emit('remove-preset', p.path)"
        >
          <span class="material-symbols-outlined" aria-hidden="true">close</span>
        </button>
      </span>
    </div>
    <!-- The AGENT PICKER is the one row that keeps its CONTENT width while the rest of the column
         spans the cell: it is a segmented control, so stretching it would widen the pill's
         background and fit nothing more into it. It still wraps rather than overflowing — the
         options do not fit one row in a narrow cell — and the row that falls to the next line is
         centred rather than hanging off the left. -->
    <div
      data-testid="agent-picker"
      class="inline-flex max-w-full flex-wrap justify-center gap-0.5 rounded-[7px] border border-border bg-deep p-0.5"
      role="radiogroup"
      :aria-label="t('tips.launch.agentPicker')"
    >
      <button
        v-for="option in markedOptions"
        :key="option.agent"
        type="button"
        :data-testid="`agent-picker-${option.agent}`"
        class="inline-flex cursor-pointer items-center gap-1.5 rounded-[5px] border-none px-3 py-1 font-sans text-[12px] font-medium"
        :class="[agent === option.agent ? 'bg-elevated text-fg' : 'bg-transparent text-dim hover:text-fg', { 'opacity-50': option.unavailable }]"
        :data-unavailable="option.unavailable || undefined"
        role="radio"
        :aria-checked="agent === option.agent"
        :data-tip="option.tip ? t(option.tip.key, option.tip) : undefined"
        @click="emit('update:agent', option.agent)"
      >
        <!-- The mark inherits `currentColor`, so the selected option's mark brightens with its
             label rather than staying a fixed swatch beside dimmed text. -->
        <AgentMark v-if="option.mark" :agent="option.mark" />
        <span v-else class="material-symbols-outlined text-[13px]" aria-hidden="true">{{ option.symbol }}</span>
        <!-- The label in its own element: a Material Symbol is a LIGATURE, so the icon's name is
             real text inside the button and `.text()` reads "terminal Shell". Asking for the label
             is what keeps a caller (and a test) able to say what the option is called. -->
        <span data-testid="agent-picker-label">{{ option.label }}</span>
      </button>
    </div>
    <p v-if="blockedNotice" data-testid="agent-unavailable" role="status" class="max-w-full text-center font-sans text-[11px] leading-snug text-amber">
      {{ blockedNotice }}
      <a
        v-if="blockedAgent?.installGuide"
        data-testid="agent-install-guide"
        :href="blockedAgent.installGuide"
        target="_blank"
        rel="noopener noreferrer"
        class="text-current underline underline-offset-2 hover:opacity-80"
        >{{ t("launch.agentUnavailable.installGuide") }}</a
      >
      {{ t("launch.agentUnavailable.restartNote") }}
    </p>
    <label class="flex flex-col items-center gap-1.5" :class="LAUNCH_ROW">
      <span class="font-sans text-[11px] uppercase tracking-[0.05em] text-dim">Working directory</span>
      <span class="flex w-full items-stretch gap-1.5">
        <span class="relative min-w-0 flex-auto">
          <input
            ref="dirInput"
            v-model="dirField"
            data-testid="cell-dir-input"
            class="box-border w-full rounded-md border border-border bg-input px-2.5 py-[7px] font-mono text-[12px] text-fg focus:border-accent focus:outline-none"
            type="text"
            placeholder="/path/to/project"
            spellcheck="false"
            autocomplete="off"
            role="combobox"
            aria-autocomplete="list"
            :aria-expanded="suggestionsOpen"
            :aria-controls="dirSuggestListId"
            :aria-activedescendant="suggestionsOpen && highlightedSuggestion >= 0 ? `${dirSuggestListId}-${highlightedSuggestion}` : undefined"
            @focus="dirFieldFocused = true"
            @blur="dirFieldFocused = false"
            @keydown.up="onDirKey('ArrowUp', $event)"
            @keydown.down="onDirKey('ArrowDown', $event)"
            @keydown.tab.exact="onDirKey('Tab', $event)"
            @keydown.esc="onDirKey('Escape', $event)"
            @keydown.enter="onDirKey('Enter', $event)"
          />
          <!-- mousedown, not click: a click would blur the field first, and the list closes on blur. -->
          <ul
            v-if="suggestionsOpen"
            :id="dirSuggestListId"
            data-testid="cell-dir-suggestions"
            role="listbox"
            :aria-label="t('launch.dirSuggestions')"
            class="absolute left-0 right-0 top-full z-20 mt-1 max-h-60 overflow-y-auto rounded-md border border-border bg-elevated py-1 shadow-lg"
          >
            <li
              v-for="(suggestion, index) in dirSuggestions"
              :id="`${dirSuggestListId}-${index}`"
              :key="suggestion"
              data-testid="cell-dir-suggestion"
              role="option"
              :aria-selected="index === highlightedSuggestion"
              :data-tip="suggestion"
              class="cursor-pointer truncate px-2.5 py-[3px] text-left font-mono text-[12px]"
              :class="index === highlightedSuggestion ? 'bg-hover text-fg' : 'text-secondary'"
              @pointerenter="highlightedSuggestion = index"
              @mousedown.prevent="acceptSuggestion(index)"
            >
              {{ `${suggestionName(suggestion)}/` }}
            </li>
          </ul>
        </span>
        <button
          v-if="!remoteServer"
          type="button"
          data-testid="cell-dir-pick"
          class="flex-none inline-flex items-center justify-center px-2 rounded-md border border-border bg-elevated text-secondary cursor-pointer enabled:hover:bg-hover enabled:hover:text-fg enabled:hover:border-accent disabled:cursor-default disabled:opacity-40"
          :disabled="filePickerOpen"
          :data-tip="t('tips.launch.chooseFolder')"
          :aria-label="t('tips.launch.chooseFolderAria')"
          @click="pickDir"
        >
          <span class="material-symbols-outlined text-[18px]" aria-hidden="true">folder_open</span>
        </button>
        <button
          type="button"
          data-testid="cell-dir-go"
          class="inline-flex flex-none cursor-pointer items-center justify-center rounded-md border border-border bg-elevated px-2 text-secondary enabled:hover:border-accent enabled:hover:bg-hover enabled:hover:text-fg disabled:cursor-default disabled:opacity-40"
          :disabled="!dir.trim() || !!takenWorktreeAt(targetDir) || !!blockedAgent || creatingDir || (dirMissing && missingDirMode === 'refuse')"
          :data-tip="takenWorktreeAt(targetDir) ?? (dirMissing ? missingDirNotice : t('tips.launch.start'))"
          :aria-label="t('tips.launch.startAria')"
          @click="startHere"
        >
          <span class="material-symbols-outlined text-[18px]" aria-hidden="true">play_arrow</span>
        </button>
      </span>
      <!-- The field can be pointed AT a worktree — pasted, or filled by a chip — which is the same
           launch the worktree row refuses. Saying why beats a play button that just does nothing. -->
      <span v-if="takenWorktreeAt(targetDir)" data-testid="cell-dir-busy" class="font-sans text-[11px] leading-snug text-amber">{{
        takenWorktreeAt(targetDir)
      }}</span>
      <span v-if="dirMissing && !missingDirWaiting" data-testid="cell-dir-missing" role="status" class="font-sans text-[11px] leading-snug text-amber">{{
        missingDirNotice
      }}</span>
      <span v-if="missingDirProblem" data-testid="missing-dir-problem" role="alert" class="break-all font-sans text-[11px] leading-snug text-amber">{{
        t(`missingDir.problem.${missingDirProblem.reason}`, { detail: missingDirProblem.detail })
      }}</span>
      <span v-if="pickError" data-testid="cell-dir-pick-error" role="alert" class="font-sans text-[11px] leading-snug text-amber">{{ pickError }}</span>
    </label>
    <!-- Outside the label, which would hand a click on its text to the field. -->
    <MissingDirChoice
      v-if="missingDirWaiting"
      :class="LAUNCH_ROW"
      :path="missingDirWaiting.path"
      :creating="creatingDir"
      :take-keyboard="missingDirWaiting.keyboardStayed"
      @choose="answerMissingDir"
    />
    <!-- Codex has its own model configuration and doesn't read this one. Keyed on the AGENT
         PICKER, not on the agent the cell will run: that reads "claude" while Shell is picked (a
         shell has no agent), and a model picker over a shell would offer a choice nothing acts
         on. A CUSTOM agent gets it too — it runs Claude Code, and the wrapper's own `--model`
         is consumed by the wrapper (it sits before the `--`), so the two do not collide. -->
    <ModelPicker v-if="launchesClaude" :model-value="choice" @update:model-value="(value) => emit('update:choice', value)" />
    <AccountPicker
      v-if="accountChoices.length"
      :accounts="accountChoices"
      :model-value="account ?? null"
      @update:model-value="(value) => emit('update:account', value)"
    />
    <!-- A GUI tool group is a per-DIRECTORY registration in Claude Code's own MCP config, not
         a per-launch choice — but it only takes effect when a session starts, so this is
         where it belongs: decided before the thing it configures exists.
         BOTH agents: claude reads that config itself, and a codex cell is handed the same
         groups as resolved URLs at spawn (server/session/spawn/agents/spawn-codex.ts), so one switch
         answers for both. It is still Claude Code's file — writing it needs the `claude`
         CLI on PATH, which is why a failure here says so rather than silently doing nothing.
         One row per group in TOOL_GROUPS, because one switch is one MCP server: render and
         media both draw but differ in what a call costs, and data and external do not draw at
         all — the split is exactly what the grouping exists for (common/toolGroups.ts). -->
    <template v-if="mcpGroupDir && launchesAgent">
      <!-- The workspace gets every tool automatically, so it is TOLD, not asked. A switch here
           would register a group URL with nothing left to serve: a control that does nothing.
           Asked of the AGENT as well as the directory — Antigravity in the workspace takes the
           `v-else` and gets the switches, because that is genuinely how it reaches any tool. -->
      <div v-if="workspaceGivesEveryTool" data-testid="cell-mcp-all" class="flex flex-col gap-0.5" :class="LAUNCH_ROW">
        <span class="font-sans text-[11px] uppercase tracking-[0.05em] text-dim">{{ t("launch.mcpGroupsTitle") }}</span>
        <span class="font-sans text-[11px] leading-snug text-secondary">
          <span class="material-symbols-outlined mr-[3px] align-middle text-[13px]" aria-hidden="true">workspaces</span>
          {{ t("launch.mcpGroupsAll", { groups: allToolGroupNames }) }}
        </span>
      </div>
      <!-- The hover names the server id and its tools (mcpGroupTitle); it sits on the ROW so
           the text is reachable from the label as well as the box.
           A `template v-else` around the loop rather than `v-else` ON it: v-if and v-for on one
           element is the ambiguity eslint-plugin-vue forbids. -->
      <template v-else>
        <div data-testid="cell-mcp-heading" class="flex items-baseline justify-between gap-2" :class="LAUNCH_ROW">
          <span class="font-sans text-[11px] uppercase tracking-[0.05em] text-dim">{{ t("launch.mcpGroupsTitle") }}</span>
        </div>
        <!-- The visible label says what the agent gains and when to want it; the group id a user
             cannot decide from is left to the hover. An always-on group (#3858) is on whatever the
             box says, so the box is labelled by what ticking it still adds: the withheld presentBrep. -->
        <label
          v-for="group in TOOL_GROUPS"
          :key="group"
          :data-testid="`cell-mcp-row-${group}`"
          class="flex justify-between gap-2"
          :class="[LAUNCH_ROW, isAlwaysOnGroup(group) ? 'items-end' : 'items-start']"
          :data-tip="mcpGroupTitle(group)"
        >
          <span :id="mcpGroupTextId(group)" class="flex min-w-0 flex-col gap-0.5 font-sans text-[11px] leading-snug">
            <span class="text-fg"
              >{{ t(`launch.mcpGroups.${group}.title`) }}
              <span v-if="isAlwaysOnGroup(group)" :data-testid="`cell-mcp-always-on-${group}`" class="ml-1 text-dim">{{
                t("launch.mcpGroupAlwaysOn")
              }}</span></span
            >
            <span class="text-secondary">{{ t(`launch.mcpGroups.${group}.hint`) }}</span>
            <span v-if="group === BREP_GROUP && !isAlwaysOnGroup(group)" :data-testid="`cell-mcp-brep-included-${group}`" class="text-secondary">{{
              t("launch.mcpGroupBrepIncluded")
            }}</span>
            <span v-if="isAlwaysOnGroup(group)" :data-testid="`cell-mcp-brep-${group}`" class="mt-0.5 flex flex-col border-l border-border pl-2">
              <span class="text-fg">{{ t("launch.mcpGroupBrep") }}</span>
              <span class="text-secondary">{{ t("launch.mcpGroupBrepHint") }}</span>
            </span>
          </span>
          <span class="flex shrink-0 items-center gap-2">
            <span v-if="mcpGroupBusy[group]" class="font-sans text-[11px] text-dim">saving…</span>
            <span v-else-if="mcpGroupFailure(group)" class="font-sans text-[11px] text-err-text" :data-tip="mcpGroupFailure(group)">failed</span>
            <input
              v-model="mcpGroupEnabled[group]"
              :data-testid="`cell-mcp-toggle-${group}`"
              type="checkbox"
              class="h-3.5 w-3.5 cursor-pointer accent-accent"
              :disabled="mcpGroupBusy[group]"
              :data-tip="mcpGroupTitle(group)"
              :aria-label="t('tips.launch.mcpGroupAria', { server: toolGroupServerId(group), tools: toolsInGroup(group).join(', '), dir: mcpGroupDir })"
              :aria-describedby="mcpGroupTextId(group)"
              @change="applyMcpGroup(group)"
            />
          </span>
        </label>
        <!-- A switch writes the directory's registration; a running agent was handed its tools when it
             started, so without this the toggle looks like it did nothing. -->
        <p data-testid="cell-mcp-next-start" class="m-0 font-sans text-[11px] leading-snug text-secondary" :class="LAUNCH_ROW">
          {{ t("launch.mcpGroupsNextStart") }}
        </p>
      </template>
    </template>
    <!-- Everything below is per-directory and is dropped the moment the field changes, so without
         this the sections read "this directory has no sessions, no worktrees, no scripts" for the
         length of the debounce and the fetch — an answer, and a wrong one. -->
    <div
      v-if="dirListsLoading"
      data-testid="cell-dir-loading"
      class="flex items-center justify-center gap-1.5 font-sans text-[11px] text-dim"
      :class="LAUNCH_ROW"
      role="status"
    >
      <span class="material-symbols-outlined animate-spin text-[14px]" aria-hidden="true">progress_activity</span>
      Loading this directory's sessions, worktrees and scripts…
    </div>
    <!-- Not in the workspace, even when it happens to be a git repo. A worktree isolates work on
         ONE codebase onto a branch; the workspace is the hub a session works FROM — the place the
         agent reads and writes shared state (wiki, collections, accounting), which is exactly what
         a detached branch would cut it off from. Offering it there is offering a mistake. -->
    <div
      v-if="worktreeList.isGit && launchesAgent && !inWorkspace"
      data-testid="cell-worktrees"
      class="flex flex-col items-stretch gap-1.5"
      :class="LAUNCH_ROW"
    >
      <span class="font-sans text-[11px] uppercase tracking-[0.05em] text-dim">or isolate in a worktree (git repo)</span>
      <!-- Said here rather than left to be inferred from a row that behaves differently each time:
           the one-session rule is why a row resumes instead of launching, and why one of them
           cannot be clicked at all. -->
      <span data-testid="wt-note" class="font-sans text-[11px] leading-snug text-dim"
        >A worktree is tied to a branch, so it runs one agent session and is never started twice: a row resumes the session it already has, and a row marked
        <span class="text-amber">in use</span> is open in another terminal.</span
      >
      <div class="flex gap-1.5">
        <input
          v-model="worktreeTask"
          data-testid="wt-task"
          class="box-border w-full rounded-md border border-border bg-input px-2.5 py-[7px] font-mono text-[12px] text-fg focus:border-accent focus:outline-none w-auto min-w-0 flex-auto"
          type="text"
          placeholder="task name (e.g. fix-login)"
          :aria-label="t('tips.launch.worktreeTaskAria')"
          spellcheck="false"
          @keydown.enter="createWorktreeAndLaunch"
        />
        <!-- Held while any worktree action runs, and it says which: `git worktree add` checks out
             the whole tree, so on a large repository the only thing distinguishing "working" from
             "the click did nothing" is this label (#1549). -->
        <button
          data-testid="wt-start"
          class="inline-flex cursor-pointer items-center gap-1 rounded-md border border-border bg-elevated px-4 py-[7px] font-sans text-[14px] font-medium text-secondary flex-none whitespace-nowrap enabled:hover:bg-hover enabled:hover:text-fg disabled:cursor-default disabled:opacity-40"
          :disabled="worktreeBusy !== null || !worktreeTask.trim() || !!blockedAgent"
          :data-tip="worktreeBusy === CREATE_KEY ? t('tips.launch.worktreeCreating') : t('tips.launch.worktreeCreate')"
          @click="createWorktreeAndLaunch"
        >
          <span class="material-symbols-outlined" :class="{ 'animate-spin': worktreeBusy === CREATE_KEY }" aria-hidden="true">{{
            worktreeBusy === CREATE_KEY ? "progress_activity" : "add"
          }}</span>
          {{ worktreeBusy === CREATE_KEY ? "Creating…" : "New worktree" }}
        </button>
      </div>
      <!-- Until #1549 a refused create showed nothing whatever, so a base branch that is not
           checked out locally and a click that never registered looked exactly alike. -->
      <span v-if="worktreeError" data-testid="wt-error" role="alert" class="font-sans text-[11px] leading-snug text-amber">{{ worktreeError }}</span>
      <div v-for="w in worktreeList.worktrees" :key="w.path" class="flex items-center gap-1.5">
        <button
          class="flex-auto min-w-0 text-left rounded-md border bg-elevated font-mono text-[12px] py-[5px] px-2.5 truncate"
          :class="[
            worktreeAction(w.session) === 'busy' ? 'border-amber text-dim' : 'border-border text-secondary',
            worktreeRowHeld(w) ? 'cursor-not-allowed' : 'cursor-pointer hover:bg-hover hover:text-fg',
          ]"
          data-testid="worktree-reuse"
          :disabled="worktreeRowHeld(w)"
          :data-tip="worktreeTitle(w)"
          @click="openWorktree(w)"
        >
          ⎇ {{ w.task
          }}<span v-if="w.dirty" data-testid="wt-dirty" class="ml-1.5 text-[var(--warn-text,#e0a030)]" :data-tip="t('tips.launch.worktreeDirty')">●</span>
          <span v-if="worktreeAction(w.session) === 'busy'" data-testid="wt-busy" class="ml-1.5 font-sans text-[11px] text-amber">in use</span>
          <span v-else-if="worktreeAction(w.session) === 'resume'" data-testid="wt-resume" class="ml-1.5 font-sans text-[11px] text-dim">resume</span>
          <!-- The row waits on up to four `claude mcp add` calls before the cell launches, and it
               stays on screen for all of them. -->
          <span
            v-if="worktreeBusy === openKey(w)"
            data-testid="wt-opening"
            class="material-symbols-outlined ml-1.5 animate-spin align-middle text-[13px]"
            aria-hidden="true"
            >progress_activity</span
          >
        </button>
        <button
          data-testid="wt-del"
          class="flex-none cursor-pointer rounded-md border-none bg-transparent px-1.5 py-1 text-[13px] enabled:hover:bg-[var(--err-hover-bg)] disabled:cursor-default disabled:opacity-40"
          :disabled="worktreeBusy !== null"
          :data-tip="worktreeBusy === removeKey(w) ? t('tips.launch.worktreeRemoving') : t('tips.launch.worktreeRemove')"
          :aria-label="t('tips.launch.worktreeRemove')"
          @click="removeWorktree(w)"
        >
          <span class="material-symbols-outlined" :class="{ 'animate-spin': worktreeBusy === removeKey(w) }" aria-hidden="true">{{
            worktreeBusy === removeKey(w) ? "progress_activity" : "delete"
          }}</span>
        </button>
      </div>
    </div>
    <LaunchChipList heading="or run a script" icon="play_arrow" :chips="scriptChips" @pick="runScript" />
    <LaunchChipList heading="or launch" icon="rocket_launch" :chips="launcherChips" @pick="launchProgram" />
    <!-- The picked agent's OWN conversations. Shell has none, and reaches here with an empty list
         anyway (loadForDir passes it no directory) — the `listAgent` test says so out loud rather
         than resting on that. -->
    <div v-if="listAgent && resumable.sessions.length" data-testid="cell-resume" class="flex min-h-0 flex-col items-center gap-1.5" :class="LAUNCH_ROW">
      <span data-testid="cell-resume-heading" class="font-sans text-[11px] uppercase tracking-[0.05em] text-dim">{{ resumeHeading }}</span>
      <input
        v-if="showResumeFilter"
        v-model="resumeQuery"
        data-testid="cell-resume-filter"
        class="w-full rounded-md border border-border bg-input px-2.5 py-[5px] font-sans text-[12px] text-fg focus:border-accent focus:outline-none"
        type="text"
        :placeholder="t('launch.resumeFilterPlaceholder')"
        :aria-label="t('launch.resumeFilterAria')"
        spellcheck="false"
      />
      <span
        v-if="showResumeFilter && shownResumable.length === 0"
        data-testid="cell-resume-nomatch"
        class="font-sans text-[12px] text-dim"
        aria-hidden="true"
        >{{ t("launch.resumeNoMatch") }}</span
      >
      <span v-if="showResumeFilter" data-testid="cell-resume-status" role="status" class="sr-only">{{
        shownResumable.length === 0 ? t("launch.resumeNoMatch") : ""
      }}</span>
      <div class="flex w-full flex-col gap-1">
        <div v-for="s in shownResumable" :key="s.id" class="flex w-full items-center gap-1.5">
          <button
            data-testid="cell-resume-item"
            class="flex flex-auto min-w-0 items-baseline justify-between gap-2 rounded-md border bg-deep px-2.5 py-[5px] text-left font-sans text-[12px]"
            :class="[
              { 'is-open': sessionBusy(s) },
              sessionBusy(s) ? 'border-amber text-dim cursor-not-allowed' : 'border-border text-secondary cursor-pointer hover:border-accent hover:bg-elevated',
            ]"
            :disabled="sessionBusy(s) || stopping === s.id"
            :data-tip="sessionBusy(s) ? t('tips.launch.sessionBusy', { title: s.title }) : s.title"
            @click="resume(s)"
          >
            <span data-testid="ri-title" class="truncate">{{ s.title }}</span>
            <!-- Which login the conversation is on, once more than one exists (#2215): the list
                 holds every account's rows, and two sessions in one directory can belong to
                 different subscriptions. -->
            <span
              v-if="s.account"
              data-testid="ri-account"
              class="flex-none whitespace-nowrap text-[11px] text-dim"
              :data-tip="t('tips.launch.onAccount', { account: accountLabel(accounts ?? [], s.account) })"
              >{{ accountLabel(accounts ?? [], s.account) }}</span
            >
            <!-- A background worker is not the user's own chat, and a FAILED one is the only thing
               here nobody was ever told about: it ran invisibly, ended badly, and pulled no
               attention on the way. Naming it in the list is what makes it findable at all. -->
            <span
              v-if="s.failed"
              data-testid="ri-failed"
              class="flex-none whitespace-nowrap text-[11px] text-err-text"
              :data-tip="t('tips.launch.workerFailed')"
              >● failed</span
            >
            <span
              v-else-if="s.hidden"
              data-testid="ri-background"
              class="flex-none whitespace-nowrap text-[11px] text-dim"
              :data-tip="t('tips.launch.background')"
              >background</span
            >
            <span
              v-if="sessionBusy(s)"
              data-testid="ri-open"
              class="flex-none whitespace-nowrap text-[11px] text-amber"
              :data-tip="t('tips.launch.openElsewhere')"
              >● open</span
            >
            <!-- Running, and nobody is holding it: a session left behind by a restart. Said here
                 because until now nothing in the app showed it — it stayed alive, unreachable,
                 until someone ran tmux by hand (#1467). -->
            <span
              v-else-if="stoppable(s)"
              data-testid="ri-running"
              class="flex-none whitespace-nowrap text-[11px] text-dim"
              :data-tip="t('tips.launch.unattended')"
              >● running</span
            >
            <span class="flex-none text-[11px] text-dim">{{ relativeTime(s.mtime) }}</span>
          </button>
          <button
            v-if="stoppable(s)"
            data-testid="ri-stop"
            class="flex-none cursor-pointer rounded-md border-none bg-transparent px-1.5 py-1 text-[13px] hover:bg-[var(--err-hover-bg)] disabled:cursor-progress"
            :disabled="stopping === s.id"
            :data-tip="t('tips.launch.stopSession')"
            :aria-label="t('tips.launch.stopSessionAria', { title: s.title })"
            @click="stopSession(s)"
          >
            <span class="material-symbols-outlined" aria-hidden="true">stop_circle</span>
          </button>
        </div>
      </div>
    </div>
  </div>
</template>
