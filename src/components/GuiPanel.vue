<script setup lang="ts">
import { ref, computed, watch, nextTick, onBeforeUnmount, provide } from "vue";
import { useSessionFeed } from "../composables/useSessionFeed";
import { onToolGroupsAnnounced } from "../composables/useToolGroupsAnnounce";
import { getPlugin } from "../plugins-registry";
import PluginFrame from "./PluginFrame.vue";
import AppLauncher from "./AppLauncher.vue";
import { canvasAppsRequests, takeCanvasAppsRequest } from "../composables/canvasAppsRequest";
import { availableToolsFrom, toolSections as groupToolSections, type AvailableTool } from "../utils/toolSections";
import { reconcileCollectionCard } from "../../common/collectionSeed";
import { collapseByIdentity } from "../utils/canvasCollapse";
import { storyRootDirsFrom } from "../utils/canvasCardPath";
import { useAppConfig } from "../composables/useAppConfig";
import { useCanvasCardHeight } from "../composables/useCanvasCardHeight";
import { isRecord } from "../../common/isRecord";
import { isUnknownArray } from "../../common/isUnknownArray";
import { jsonBody } from "../jsonBody";
import { fetchWithTimeout } from "../utils/fetchWithTimeout";
import { pushCollectionSurface, popCollectionSurface, type CollectionSurface } from "../composables/collectionSurface";
import { cachedProjectIdForCwd, projectIdForCwd } from "../composables/collectionProject";
import { useI18n } from "vue-i18n";
import { pathOnHost, sessionChannelOf } from "./remoteCell";
import type { CanvasCardResult } from "./remoteCanvasCards";
import { PLUGIN_HOST_KEY } from "../composables/pluginRuntime";
import { canvasFollowState, newestCardLandingPx, type CanvasFollowState } from "../utils/canvasFollow";
import { TOOL_NAME as DOCUMENT_TOOL } from "@mulmoclaude/markdown-plugin/vue";
import { draftHandlerFor, type DraftHandler } from "../utils/cardDraft";

const { t } = useI18n();

// The GUI panel renders the toolResults produced by GUI-protocol plugins. It
// mirrors the terminal's active session: live results arrive on that session's
// pub/sub channel, history is replayed from /api/agent/toolResults/:id on (re)select.
// Each result is rendered by its plugin's viewComponent (getPlugin(toolName)) — no
// hard-coded type switch. See the spike doc.
type ToolResult = CanvasCardResult;

const props = defineProps<{
  sessionId: string | null;
  /** The directory the session this panel mirrors is running in. A `presentCollection` card
   *  SELF-FETCHES by slug, so without it the fetch went to the workspace and a collection living
   *  in the session's own folder came back "not found". */
  cwd?: string | null;
  sendTextMessage: (text: string) => boolean;
  /** Puts a card's draft in the mirrored cell's input without sending it; absent when that cell takes no input. */
  draftTextMessage?: DraftHandler | undefined;
  // Whether the panel currently covers the terminal area. Owned by the grid (it is the grid's
  // layout that changes), shown here because the button that flips it lives in this toolbar.
  expanded?: boolean;
  // Why this panel cannot show anything, when that is knowable. The pane outlives the cell it
  // was opened on — walking the zoom to a launcher or to a directory with no render MCP leaves
  // it mounted — and the empty-state hint below ("ask Claude to use one of these") is a LIE in
  // both cases: there is nothing to ask, or nothing that could answer. Absent/null means the
  // panel is usable, which keeps the single view (where it always is) unchanged.
  unavailable?: "no-session" | "no-canvas-mcp" | null;
  /** The remote host the session runs on (#3506), null or absent for this machine. Its cards are read
   *  there, and a card is drawn only where its plugin says how it draws from there (`onRemote`). */
  host?: string | null;
}>();
// `appOpened`: a card was just stored for this session by hand, which the grid's "not enabled" check
// has not seen (a cell whose agent has no drawing tools).
const emit = defineEmits<{ toggleExpand: []; close: []; appOpened: [] }>();

const DRAFTING_TOOLS: ReadonlySet<string> = new Set([DOCUMENT_TOOL]);

const results = ref<ToolResult[]>([]);

// One card off the live channel. The channel carries untrusted JSON, and this panel keys and
// dedupes by uuid — a card without one is not something it can render. The optional fields are
// carried through as they arrive (each is `unknown` or a string the views check themselves).
function readToolResult(raw: unknown): ToolResult | null {
  if (!isRecord(raw) || typeof raw.uuid !== "string" || typeof raw.toolName !== "string") return null;
  return {
    uuid: raw.uuid,
    toolName: raw.toolName,
    ...(typeof raw.title === "string" ? { title: raw.title } : {}),
    ...(typeof raw.message === "string" ? { message: raw.message } : {}),
    ...(raw.data !== undefined ? { data: raw.data } : {}),
    ...(raw.jsonData !== undefined ? { jsonData: raw.jsonData } : {}),
    ...(raw.viewState !== undefined ? { viewState: raw.viewState } : {}),
  };
}

// Auto-follow state. Declared HERE, above useSessionFeed: its session watcher is `immediate`, so
// the onSessionChange below runs during that call — a declaration further down would still be in
// its temporal dead zone when it fires.
const scrollRef = ref<HTMLElement | null>(null);
// Where the reader is relative to the newest card (see canvasFollow.ts). Ported from
// MulmoClaude's StackView (#2179): a reader who scrolled UP to look at an earlier card must not be
// yanked back down.
const followState = ref<CanvasFollowState>("landed");
const FOLLOW_THRESHOLD_PX = 80;

// Deduping by uuid mirrors applyToolResultToSession.
const { upsert } = useSessionFeed(results, {
  sessionId: () => props.sessionId,
  historyUrl: (id) => pathOnHost(props.host, `/api/agent/toolResults/${encodeURIComponent(id)}`),
  historyKey: "toolResults",
  channel: (id) => sessionChannelOf(props.host, id),
  identify: (result) => result.uuid,
  // The channel carries untrusted JSON; a card with no uuid cannot be deduped or keyed, so it is
  // not a result this panel can render.
  parse: readToolResult,
  // The one pair uuid dedupe cannot relate: a collection placeholder seeded by the browser at
  // spawn, and the agent's own presentCollection card for the same collection. Different writers,
  // different uuids, one thing on screen — the real card wins. The server applies the same rule to
  // what it stores, so a reload agrees with what is here now.
  reconcile: (list, incoming) => reconcileCollectionCard(list, incoming),
  // Drop the previous session's views the moment the session changes, rather than when its
  // replacement's history arrives: until then the panel would still be showing another cell's
  // drawings under this cell's name.
  //
  // Re-arming the auto-follow gate is part of the same reset: having scrolled up in the cell you
  // came from must not decide where you land in the one you switched to, and arriving on the
  // newest card is the point of the follow.
  onSessionChange: () => {
    results.value = [];
    followState.value = "landed";
  },
});

// A plugin view changed its state (e.g. a form field edited / submitted). Per the
// gui-chat-protocol contract the view may emit a PARTIAL ToolResult (e.g. just
// `{ viewState }`), so merge it into the existing result rather than replacing —
// otherwise data/jsonData/uuid/toolName would be lost.
//
// `persistOnly` is a deliberate trade-off: the view emits on every change, and
// without it the server would re-publish on the session channel straight back to
// THIS panel — the echo arrives with fresh object identity, the view treats it as a
// new result and re-seeds, re-emitting → an infinite flicker loop. So we suppress
// the broadcast and rely on the local upsert() above. The cost: a second browser
// tab on the same session won't see live view-state updates (it picks them up on
// reload from the stored result) — acceptable for a local single-client tool.
async function onUpdateResult(existing: ToolResult, update: Partial<ToolResult>) {
  const merged: ToolResult = { ...existing, ...update };
  upsert(merged);
  // Not written back for a remote card: that route is the agent's own, not forwarded (#3506).
  if (!props.sessionId || props.host) return;
  try {
    await fetchWithTimeout("/api/agent/toolResult", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...merged, sessionId: props.sessionId, persistOnly: true }),
    });
  } catch {
    // Best-effort persistence; the live view already updated.
  }
}

const hasContent = computed(() => results.value.length > 0);

// The directories a card's wire path is read against, so `stories/<tail>` + a root id names a FILE
// rather than a spelling that moves when the user registers another directory (#1976). A singleton
// ref filled in by the shell's `loadConfig`, the way Terminal.vue and MulmoMenu.vue read it — and
// reactive on purpose: cards drawn before the config lands keep the old identity, and re-collapse
// against the file the moment it arrives.
const { storiesRoots } = useAppConfig();
const storyRoots = computed(() => storyRootDirsFrom(storiesRoots.value));

// What a result IS, for the purpose of "this is the same thing you already drew". The plugin
// decides (Registration.identityOf); the toolName prefix is added here so two plugins returning
// the same string — a collection slug that happens to read like a path — stay separate.
function cardIdentity(result: ToolResult): string | null {
  const identity = getPlugin(result.toolName)?.identityOf?.(result, storyRoots.value) ?? null;
  return identity === null ? null : `${result.toolName}:${identity}`;
}

// The cards actually rendered: one per identity, newest at that identity's newest position. See
// canvasCollapse.ts for why the superseded ones are dropped rather than kept as members.
const cards = computed(() => collapseByIdentity(results.value, cardIdentity));

// v-for key. The UUID, deliberately — NOT the identity, which would look like the tidier choice
// (same subject, same key, one instance kept across edits) and is the wrong one.
//
// The remount IS the refresh. A re-presented card is meant to show state that CHANGED, and the
// views have no other way to learn that. The collection View reloads from a
// `watch(activeSlug, …)`: re-presenting the same collection leaves that slug identical, so the
// watch never fires, and MulmoTerminal does not configure the package's optional
// `subscribeChanges` hook (see src/composables/collectionUi.ts) that would otherwise push the
// change in. Keeping the instance therefore keeps its STALE contents — a card that collapsed to
// "the newest" while rendering the oldest, which is worse than the stacking this replaces.
// presentHtml's iframe and presentDocument's rendered body are the same story.
//
// What is lost is what the view held internally — the table's scroll position, expanded rows —
// and that is exactly what today's behaviour already loses, since today every edit draws a whole
// new card. Correct-and-unchanged beats stale-but-smooth. Caught by Codex on PR #1223; pinned by
// "remounts the view … so it refetches" in GuiPanelCollapse.spec.ts.
// The PROJECT SCOPE is part of the key, not decoration: a `presentCollection` card self-fetches
// by slug, so a card mounted before the scope resolved fetched against the workspace. Keying on
// the scope remounts it when the scope lands — the same refetch-by-remount this file already
// relies on above, applied to the one input a card cannot see change.
const cardKey = (result: ToolResult) => `${scopeId.value ?? ""}\u0000${result.uuid}`;

// Each card paired with the plugin that draws it, resolved ONCE here rather than in the template.
// A template cannot carry `v-if="getPlugin(...)"` narrowing across to the sibling attributes, so
// expressing this inline meant looking the plugin up four times per card and asserting away the
// undefined three times — and a non-null assertion inside a template is invisible to
// @typescript-eslint/no-non-null-assertion, which is on and catches the same thing in .ts (#1231).
// Resolving here puts it where the compiler proves it instead.
// A remote cell's card is drawn from the result its plugin hands the view for that host, or listed by
// name when it cannot be drawn here (#3506).
const drawableCards = computed(() =>
  cards.value.flatMap((result) => {
    const plugin = getPlugin(result.toolName);
    if (!plugin) return [];
    const shown = props.host ? (plugin.onRemote?.(result, props.host) ?? null) : result;
    return [{ result, plugin, shown }];
  }),
);
// A view's own dispatch goes to the host its card came from.
provide(PLUGIN_HOST_KEY, () => props.host ?? null);

// Auto-follow. The pane never scrolled itself, so each new card landed below the fold and the
// user had to go find it; collapsing above removes most of that, but a card can still arrive
// under an earlier one that is still on screen. State is declared above useSessionFeed.

// The newest card's landing position in the pane's scroll coordinates. Cards are the pane's
// direct children marked data-canvas-card; the empty and unavailable notes are not.
function landingPx(element: HTMLElement): number {
  const cards = element.querySelectorAll<HTMLElement>(":scope > [data-canvas-card]");
  const newest = cards.item(cards.length - 1);
  const cardTopPx = newest ? newest.getBoundingClientRect().top - element.getBoundingClientRect().top + element.scrollTop : null;
  return newestCardLandingPx(element, cardTopPx, parseFloat(getComputedStyle(element).paddingTop));
}

function onScroll() {
  const element = scrollRef.value;
  if (!element) return;
  // A programmatic jump lands ON the landing position, so it re-affirms "landed" rather than
  // cancelling it — which is why this needs no suppression flag around the scroll below.
  followState.value = canvasFollowState(element.scrollTop, landingPx(element), FOLLOW_THRESHOLD_PX);
}

// Changes when a card is added, or when a DIFFERENT result takes the last slot (a re-presented
// collection moving down from above). Deliberately NOT sensitive to a view persisting its own
// state: onUpdateResult replaces the object but keeps its uuid, and following a form's every
// keystroke back to the bottom would fight the person typing in it.
const latestCardKey = computed(() => {
  const list = cards.value;
  const last = list[list.length - 1];
  return `${list.length}:${last?.uuid ?? ""}`;
});

// After the pending layout — the new/resized card's position is what we are scrolling to.
function scrollToNewestCard() {
  void nextTick(() => {
    const element = scrollRef.value;
    if (element) element.scrollTop = landingPx(element);
  });
}

// A new card is followed by a reader anywhere on the newest card, including part-way down a tall
// one: it is the card they were reading that just stopped being the newest.
watch(latestCardKey, () => {
  if (followState.value !== "away") scrollToNewestCard();
});

// Fixed-height cards are sized from THIS box rather than from the viewport — see
// useCanvasCardHeight for why `vh` was the wrong unit for a panel that sits under the app
// chrome. Re-pinning on resize is part of it: every card changes height at once, which moves
// the landing position while the browser holds scrollTop in pixels, so a reader parked there
// would otherwise be left mid-card by a window resize. A reader part-way down a tall card is
// left alone: re-pinning them would move them back to its top on every resize.
useCanvasCardHeight(scrollRef, () => {
  if (followState.value === "landed") scrollToNewestCard();
});

// What each tool produces, so the empty state says what asking for one would get rather than
// only naming it. A Map for the same reason common/toolGroups.ts uses one, and consulted with a
// fallback: the NAMES come from the group table, so a tool added there shows up here
// immediately — unnamed rather than missing, which is the failure that is noticed.
const TOOL_HINTS = new Map<string, string>([
  ["presentDocument", "a formatted document, written in markdown"],
  ["presentForm", "a form to fill in and send back"],
  ["presentChart", "a chart from a set of data"],
  ["presentSpreadsheet", "a spreadsheet with live formulas — edit a cell and the sheet recalculates"],
  ["presentHtml", "a self-contained web page"],
  ["presentShapeScript", "a 3D model you can rotate and zoom, written as ShapeScript"],
  ["renderShapeScript", "a picture of a 3D model from several angles at once, saved as a PNG"],
  ["exportShapeScriptUsdz", "a 3D model saved as a USDZ file — AR Quick Look on iPhone and iPad, Quick Look preview on a Mac"],
  ["exportShapeScriptStl", "a 3D model saved as an STL file for 3D printing — one watertight solid in millimetres, with a printability report"],
  ["presentBrep", "a solid part for manufacturing, built from a replicad script and checked — with STEP, STL and drawings to download"],
  ["showInPane", "a file opened in the Files pane beside your terminal, in the view and at the line asked for"],
  ["requestCheck", "a checklist for you to mark OK or NG, sent back to the agent when you finish"],
  ["askUser", "a decision for you to make on the Overview, with its background and what each choice leads to"],
  [
    "importData",
    "public statistics (e-Stat), a company's annual report (EDINET) or public record (gBizINFO), a corporation's registered facts (corporate numbers), a Bank of Japan or FRED time series, or a US-listed company's annual figures (SEC EDGAR) found and saved as a CSV, ready for a spreadsheet",
  ],
  ["manageShapeScript", "the public 3D gallery on mulmoserver — publish, update and delete your own models, fetch any published one, list yours"],

  ["presentCollection", "a collection from this workspace, laid out to browse"],
  ["manageCollection", "reads and writes those collections and their schemas"],
  ["manageAccounting", "reads and writes the workspace's books"],
  ["manageSharedApp", "starts, runs, publishes and takes down this repository's shared app"],

  ["generateImage", "an image generated from a prompt"],
  ["retouchPhoto", "a photo with tone and colour adjustments applied, to fine-tune with sliders and save as JPEG"],
  ["animateVector", "a vector drawing that moves, played here and saved as an animated SVG"],
  ["editVideo", "a plan for editing a video (the parts kept, their order and speed, text over them), played here before it is rendered"],
  ["drawVector", "a vector drawing (paths, shapes, text, groups) to adjust and export as SVG or PNG"],
  ["composeLayers", "an image laid out from layers (photos, text, shapes, fills), to export as PNG or JPEG"],
  ["presentMulmoScript", "a MulmoScript presentation, built and played here"],
  ["manageJingleScript", "a short jingle with sound effects, played here with its waveform and cues"],

  ["useSharedApp", "shared apps other people published, from your side of them"],
  ["google", "your linked Google account: Calendar, Tasks, Drive"],
  ["readXPost", "one post on X, fetched by URL or id"],
  ["searchX", "recent posts on X matching a query"],
]);

// The tools the SERVER says this session has, asked for rather than reconstructed from the group
// table. Two things make the static answer wrong: a grid cell reaches only the groups its
// directory registered, and a plugin whose requiredEnv is unmet (searchX without X_BEARER_TOKEN)
// is dropped at load — naming either in the hint below sends the user to a tool that was never
// offered. `null` until the answer lands, which is NOT the same as "no tools": see toolSections.
const availableTools = ref<AvailableTool[] | null>(null);

async function loadAvailableTools(sessionId: string | null) {
  availableTools.value = null;
  try {
    const res = await fetchWithTimeout(sessionId ? pathOnHost(props.host, `/api/tools?sessionId=${encodeURIComponent(sessionId)}`) : "/api/tools");
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const body = await jsonBody(res);
    // Late reply for a session we have since walked away from would list another cell's tools.
    if (sessionId !== props.sessionId) return;
    if (!isUnknownArray(body.tools)) return;
    availableTools.value = availableToolsFrom(body.tools);
  } catch {
    // Leave it unknown rather than empty — the hint falls back to the full list, which is a
    // better answer than telling a working session it has nothing.
  }
}
watch(() => props.sessionId, loadAvailableTools, { immediate: true });

// The canvas is a SURFACE: it shows one session's cards, and a `presentCollection` card
// self-fetches its collection by slug through the global binding. Without a scope that fetch went
// to the workspace, so a collection living in the session's own folder came back "not found" —
// the card rendered its own failure while the tool call had succeeded.
//
// Scope only, no `nav`: a link inside a card still belongs to the full-screen browser, and a
// canvas that took navigation would swallow it.
//
// A GENERATION token for the same reason the pane has one — the lookup is async, so a session
// change or an unmount mid-flight must not let an older answer land.
const canvasSurface: CollectionSurface = { projectId: null };
pushCollectionSurface(canvasSurface);
onBeforeUnmount(() => popCollectionSurface(canvasSurface));

// Mirrored into a ref because the CARD KEY reads it: a card self-fetches on mount, so a scope
// that resolves a tick later resolves after the request it was for. Keying on it remounts the
// cards when it lands, which is how this file already makes a card refetch (see `cardKey`).
const scopeId = ref<string | null>(null);
function applyScope(resolved: string | null): void {
  canvasSurface.projectId = resolved;
  scopeId.value = resolved;
}

let scopeGeneration = 0;
watch(
  () => props.cwd,
  async (cwd) => {
    const mine = ++scopeGeneration;
    // A remote directory is in none of this machine's projects, and its collection cards are not drawn.
    if (props.host) return applyScope(null);
    // Synchronously when the project list is already warm, which it is for every canvas after the
    // first: then there is no window at all, rather than a window the cards usually win.
    const cached = cachedProjectIdForCwd(cwd ?? null);
    if (cached !== undefined) applyScope(cached);
    const resolved = await projectIdForCwd(cwd ?? null);
    if (mine === scopeGeneration) applyScope(resolved);
  },
  { immediate: true },
);

// The answer above is normally asked BEFORE it can be true: the browser is handed a session id
// while claude is still being spawned, so its MCP client has not connected to the group URLs yet
// and the server has not learned which tools this cell got.
// An announcement names a session on one host: this machine's, or a remote one's through the relay.
onToolGroupsAnnounced((announcement) => {
  if (announcement.host === (props.host ?? null) && announcement.sessionId === props.sessionId) void loadAvailableTools(props.sessionId);
});

// What this session can be asked for, grouped. Ordered by TOOL_GROUPS (blast radius, least
// first) rather than by the order the server happened to list them, so the hint does not
// reshuffle between cells, and a group with nothing available drops out entirely.
//
// While the answer is unknown, every group's members — the full list is what the panel showed
// before it could ask at all, and it beats an empty one during the moment after a cell switch.
const toolSections = computed(() =>
  groupToolSections(availableTools.value).map(({ group, names }) => ({ group, tools: names.map((name) => ({ name, hint: TOOL_HINTS.get(name) ?? "" })) })),
);

// A session with no GUI tools at all. The grid never reaches this — it reports `unavailable`
// first, and that outranks — but "ask Claude to use one of these:" above an EMPTY list is a
// dead end for any caller that does, so the hint is dropped rather than left dangling.
const hasTools = computed(() => toolSections.value.some((section) => section.tools.length > 0));

// The Apps list opens an app here without the agent (#3741). Not on a remote cell: the call route is
// this server's own and is never forwarded to another host.
const appsOpen = ref(false);
// Offered where the agent has no drawing tools too: reaching past them is what the list is for.
const appsSessionId = computed(() => (props.sessionId !== null && !props.host && props.unavailable !== "no-session" ? props.sessionId : null));
watch(appsSessionId, (id) => {
  if (id === null) appsOpen.value = false;
});
function onAppOpened(): void {
  appsOpen.value = false;
  emit("appOpened");
}
// A shortcut or the palette asked for the list; taken even when it cannot open here, so it does not
// open later on a Canvas nobody asked about.
watch(
  canvasAppsRequests,
  () => {
    if (takeCanvasAppsRequest() && appsSessionId.value !== null) appsOpen.value = true;
  },
  { immediate: true },
);
</script>

<template>
  <section class="flex h-full min-w-0 flex-1 flex-col border-l border-border bg-deep">
    <div class="py-2 px-4 bg-panel text-fg font-sans text-[14px] flex items-center justify-between">
      <span class="font-semibold">Canvas</span>
      <!-- Close sits at the RIGHT END, where the files and tools panes put theirs — three panes
           share one slot, so the button that dismisses whichever one is showing has to be in the
           same place each time. Expand is the pane's own control and sits inside it. -->
      <div class="flex items-center gap-1">
        <button
          v-if="appsSessionId"
          type="button"
          data-testid="canvas-apps-btn"
          class="flex items-center gap-0.5 rounded border-0 bg-transparent px-1 py-0.5 text-[13px] leading-none cursor-pointer"
          :class="appsOpen ? 'text-fg' : 'text-dim hover:text-fg'"
          :data-tip="t('appLauncher.openTip')"
          :aria-pressed="appsOpen"
          @click="appsOpen = !appsOpen"
        >
          <span class="material-symbols-outlined text-[15px]" aria-hidden="true">apps</span>
          {{ t("appLauncher.open") }}
        </button>
        <!-- Same glyph pair as a cell's own enlarge/restore button (CellChromeButtons), because it
             is the same gesture one level in: give this thing the whole area beside the roster. -->
        <button
          type="button"
          data-testid="canvas-expand-btn"
          class="bg-transparent border-0 text-dim text-[15px] leading-none py-0.5 px-1 cursor-pointer rounded hover:text-fg"
          :data-tip="expanded ? t('tips.panes.canvas.restore') : t('tips.panes.canvas.expand')"
          :aria-label="expanded ? t('tips.panes.canvas.restoreAria') : t('tips.panes.canvas.expandAria')"
          :aria-pressed="expanded === true"
          @click="emit('toggleExpand')"
        >
          <span class="material-symbols-outlined" aria-hidden="true">{{ expanded ? "close_fullscreen" : "open_in_full" }}</span>
        </button>
        <button
          type="button"
          data-testid="canvas-close-btn"
          class="cursor-pointer rounded border-0 bg-transparent px-1 py-0.5 text-[15px] leading-none text-dim hover:text-fg"
          :data-tip="t('tips.panes.canvas.close')"
          :aria-label="t('tips.panes.canvas.close')"
          @click="emit('close')"
        >
          <span class="material-symbols-outlined" aria-hidden="true">right_panel_close</span>
        </button>
      </div>
    </div>
    <div ref="scrollRef" data-testid="canvas-scroll" class="flex-1 overflow-y-auto px-4 py-3 font-sans text-[14px] leading-normal text-fg" @scroll="onScroll">
      <AppLauncher v-if="appsOpen && appsSessionId" :session-id="appsSessionId" @close="appsOpen = false" @opened="onAppOpened" />
      <!-- Unavailable outranks empty: both look like "nothing here", but only one of them is
           something the user can act on by talking to the agent. -->
      <div v-if="unavailable" data-testid="canvas-unavailable" class="text-[13px] text-dim">
        <template v-if="unavailable === 'no-session'">
          <div class="font-medium text-secondary">No session here</div>
          <p class="mt-1">This cell has no terminal running yet. Start one and its drawings will appear here.</p>
        </template>
        <template v-else>
          <!-- The SESSION, not the directory. The tools are handed to the agent when it starts,
               so a session begun before the switch was turned on has none of them while the
               directory it runs in is enabled — saying "directory" there sends the user to a
               switch that is already on. -->
          <div class="font-medium text-secondary">Canvas is not enabled for this session</div>
          <p class="mt-1">
            Its agent was started without the drawing tools, so nothing can appear here. They are handed out at startup: turn on
            <span class="whitespace-nowrap font-medium">CANVAS (render MCPs)</span> — or <span class="whitespace-nowrap font-medium">CANVAS (media MCPs)</span>,
            for generated images and MulmoScript — in this cell's launcher, then restart the cell.
          </p>
        </template>
      </div>
      <!-- Grouped, and the group is named: the switches in the launcher are per group, so a user
           who wants a tool that isn't listed needs to know WHICH one to turn on. The heading is
           dropped when there is only one — naming a division of one explains nothing. -->
      <div v-else-if="!hasContent && !hasTools" data-testid="canvas-no-tools" class="text-[13px] text-dim">This session has no GUI tools.</div>
      <div v-else-if="!hasContent" data-testid="canvas-empty" class="text-[13px] text-dim">
        Ask Claude to use one of these:
        <div v-for="section in toolSections" :key="section.group" class="mt-1.5">
          <div v-if="toolSections.length > 1" class="text-[11px] uppercase tracking-[0.05em] text-muted">{{ section.group }}</div>
          <ul class="mt-1 list-disc space-y-1 pl-4 marker:text-border">
            <li v-for="tool in section.tools" :key="tool.name">
              <code class="rounded-[4px] bg-subtle px-[5px] py-px">{{ tool.name }}</code>
              <template v-if="tool.hint"> &mdash; {{ tool.hint }}</template>
            </li>
          </ul>
        </div>
      </div>
      <!-- Guarded as well as cleared on session change: a stale view rendered under an
           "unavailable" heading would contradict it. -->
      <template v-for="{ result, plugin, shown } in unavailable ? [] : drawableCards" :key="cardKey(result)">
        <div
          v-if="shown === null"
          data-testid="canvas-remote-card"
          data-canvas-card
          class="text-[13px] text-dim [&+&]:mt-4 [&+&]:border-t [&+&]:border-border [&+&]:pt-4"
        >
          <code class="rounded-[4px] bg-subtle px-[5px] py-px">{{ result.title ?? result.toolName }}</code>
          <p class="mt-1">This card reads files on {{ host }}, which this Canvas does not draw yet. Open it in MulmoTerminal on {{ host }}.</p>
        </div>
        <PluginFrame
          v-else
          data-canvas-card
          class="[&+&]:mt-4 [&+&]:border-t [&+&]:border-border [&+&]:pt-4"
          :css="plugin.css"
          :height="plugin.height"
          :follows-appearance="plugin.followsAppearance"
        >
          <component
            :is="plugin.viewComponent"
            :selected-result="shown"
            :send-text-message="sendTextMessage"
            :on-draft-message="draftHandlerFor(result.toolName, DRAFTING_TOOLS, draftTextMessage)"
            @update-result="(update: Partial<ToolResult>) => onUpdateResult(result, update)"
          />
        </PluginFrame>
      </template>
    </div>
  </section>
</template>

<!-- Adjacent-frame spacing is a sibling-combinator rule with no clean utility
     equivalent, so it stays scoped; everything else is utilities. -->
