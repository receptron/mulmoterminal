<script setup lang="ts">
import { computed, onMounted, ref, useTemplateRef } from "vue";
import { useRoute } from "vue-router";
import { router } from "../router";
import NotificationBell from "./NotificationBell.vue";
import RateLimitGauge from "./RateLimitGauge.vue";
import MachineLoadGauge from "./MachineLoadGauge.vue";
import ServerLagGauge from "./ServerLagGauge.vue";
import { showLoadAverage } from "../composables/showLoadAverage";
import { usageGauge } from "../composables/usageGauge";
import { paletteSearchBox } from "../composables/paletteSearchBox";
import PaletteSearchBox from "./PaletteSearchBox.vue";
import RemoteHostControl from "./RemoteHostControl.vue";
import LauncherButton from "./LauncherButton.vue";
import CommandPalette from "./CommandPalette.vue";
import { openHelpChat } from "./helpChat";
import { openCommandPalette, paletteOpen } from "../composables/commandPalette";
import { usePaletteKeyAnywhere } from "../composables/usePaletteKeyAnywhere";
import { useI18n } from "vue-i18n";
import OfficeBar from "./OfficeBar.vue";
import { OFFICE_DOCUMENTS_PLACE, officeMode } from "../composables/officeMode";
import OfficePlaces from "./OfficePlaces.vue";
import { placeName } from "../composables/placeName";
import { CONTENT_ROUTES } from "../composables/overlayOrigin";
import { useCollectionBrowse, browseGotoIndex, browseGotoDetail } from "../composables/useCollectionBrowse";
import { useShortcuts } from "../composables/useShortcuts";
import { toolbarPinKeys } from "../composables/toolbarPins";
import { collectionChatCount } from "../composables/collectionChatSessions";
import { resolveToolbarPins, toolbarPinKey } from "../../common/toolbarPins";
import type { Shortcut } from "../../common/shortcuts";
import { filesGotoIndex } from "../composables/useFilesView";
import { useAccountingView } from "../composables/useAccountingView";
import { useWikiBrowse, wikiGotoIndex, wikiGotoTag } from "../composables/useWikiBrowse";
import { useGithubView, githubGotoIndex } from "../composables/useGithubView";
import { roomsViewOpen } from "../composables/useRoomsView";
import { listRooms } from "../composables/useRooms";
import { WORKLOG_TAG } from "../composables/worklog";
import { useGatedEntries } from "../composables/useGatedEntries";
import { blueprintsViewOpen } from "../composables/useBlueprintsView";
import { skillsViewOpen } from "../composables/useSkillsView";
import { libraryViewOpen } from "../composables/useLibraryView";
import { processesViewOpen } from "../composables/useProcessesView";
import { usageViewOpen } from "../composables/useUsageView";
import { automationsViewOpen } from "../composables/useAutomationsView";
import { overviewViewOpen, useOverviewView } from "../composables/useOverviewView";
import { useOverviewFeed, waitingCount, issuesUnread } from "../composables/overviewStore";
import { useSoundEnabled } from "../composables/useSoundEnabled";
import { audioBlocked } from "../composables/audioUnlockState";
import { soundButtonState } from "./soundButtonState";
import { useUpdateStatus } from "../composables/useUpdateStatus";
import { useGithubStar } from "../composables/useGithubStar";
import { useDropdownMenu } from "../composables/useDropdownMenu";
import type { SortMode, StatusCounts } from "./gridTabs";
import { gridStatusSummary, gridStatusTitle } from "./gridTabs";
import SortModeMenu from "./SortModeMenu.vue";
import FeatureMenu from "./FeatureMenu.vue";
import { featureMenuEntries, type FeatureMenuEntry } from "./featureMenuEntries";

// The standard header, shared by the single (App.vue) and grid (GridView.vue) views so
// both show one identical toolbar. Every launcher button now just pushes a route — the
// surface (single shell vs grid, which overlay) is derived from the URL — so navigating
// to a single-view surface (collections / accounting) inherently leaves the grid. The
// active states re-derive from route.name (via the route-backed browse/accounting
// stores). Grid-only state (`addTerminalActive`, `sortMode`) is still passed in, and
// the grid-only actions (add-terminal / set-sort) and settings stay emits.
const props = defineProps<{
  addTerminalActive?: boolean;
  sortMode?: SortMode;
  statusCounts?: StatusCounts;
  // Grid zoom state, so the header can host the roster / strip toggle (shown only while zoomed).
  showViewToggle?: boolean;
  listMode?: boolean;
}>();
const emit = defineEmits<{ (e: "add-terminal" | "toggle-view" | "settings"): void; (e: "set-sort", mode: SortMode): void }>();
const openHelp = (): void => void openHelpChat();
const { t } = useI18n();

const route = useRoute();
// Grid-wide, at-a-glance tally: how many cells are blocked (need input) / done
// (review) / working, across every page. Shown only when something is running.
const summary = computed(() => gridStatusSummary(props.statusCounts));
const summaryTitle = computed(() => gridStatusTitle(summary.value, t));
const hasSummary = computed(() => summary.value.show);
const { view: browseView } = useCollectionBrowse();
// The few favourites the user promoted out of the Collections overlay (#1984). Opening one used to
// take two presses — Collections, then the pinned row inside it — and the pins were invisible until
// the first of them. The label and the icon come from the PIN, never from the config that promoted
// it, so renaming a collection cannot leave a button here saying the old name.
const { shortcuts } = useShortcuts();
const pins = computed(() => resolveToolbarPins(shortcuts.value, toolbarPinKeys.value));
const pinActive = (pin: Shortcut): boolean => browseView.value.mode === "detail" && browseView.value.kind === pin.kind && browseView.value.slug === pin.slug;
const { isOpen: accountingOpen } = useAccountingView();
const { isOpen: wikiOpen } = useWikiBrowse();
const { isOpen: prsOpen } = useGithubView();
const { isOpen: overviewOpen } = useOverviewView();
useOverviewFeed();
const overviewTitle = computed(() => {
  const notes = [
    ...(waitingCount.value > 0 ? [t("overview.waitingTitle", { count: waitingCount.value })] : []),
    ...(issuesUnread.value ? [t("overview.issues.loadFailed")] : []),
  ];
  return notes.length > 0 ? `${t("overview.title")} (${notes.join(t("overview.separator"))})` : t("overview.title");
});
const { enabled: soundEnabled, toggle: toggleSound } = useSoundEnabled();
const soundButton = computed(() => soundButtonState(soundEnabled.value, audioBlocked.value));
const soundLabel = computed(() => t(soundButton.value.labelKey));
const { badge: updateBadge } = useUpdateStatus();
const { visible: starVisible, confirming: starConfirming, titleKey: starTitleKey, activate: activateStar } = useGithubStar();
const starTitle = computed(() => t(starTitleKey.value));

// Clicking the badge opens a popover that spells out what to run — a silent clipboard copy
// gave no hint of what happened or which command it even was.
const updateRoot = useTemplateRef<HTMLElement>("updateRoot");
const { open: updateOpen, toggle: toggleUpdate } = useDropdownMenu(updateRoot);
const copied = ref(false);
let copiedTimer: ReturnType<typeof setTimeout> | undefined;

// Copy the command shown in the popover; a brief "Copied" confirms it. Clipboard can be
// unavailable (older browser, insecure context) — then it's a no-op and the command stays on
// screen to copy by hand.
async function copyUpdateCommand(): Promise<void> {
  const command = updateBadge.value?.command;
  if (!command) return;
  try {
    await navigator.clipboard.writeText(command);
    copied.value = true;
    if (copiedTimer) clearTimeout(copiedTimer);
    copiedTimer = setTimeout(() => (copied.value = false), 1500);
  } catch {
    // best-effort — the command is on screen to copy by hand
  }
}

// TWO different questions, and answering both with one flag is what broke #892.
//   - which buttons the header OFFERS: the view underneath, so an overlay opened from the
//     grid keeps the grid's buttons instead of hiding the one just clicked
//   - which button is HIGHLIGHTED, and whether the grid is the screen: the route itself,
//     because an open overlay is not the grid even when the grid is underneath
const onGridRoute = computed(() => route.name === "terminals");
// The office is a mode (officeMode.ts): its conversation, its documents, and a view opened from
// either. Its own places and conversations take the place of the grid's controls. What tallies or orders many sessions, and the doors that lead to developer
// screens, are left out for as long as it is on.
const inOffice = computed(() => officeMode.value);
const modeSwitchTip = computed(() => t(inOffice.value ? "office.switchToTerminal" : "office.switchToOffice"));
// Lit on the DETAIL pages too, not just the index. A door that goes dark the moment you open one
// of the things behind it leaves the toolbar with nothing selected while you are plainly still
// inside that section — and since the grid's own controls hide under an overlay, nothing else
// would be lit either (Codex, PR #1201). The index/detail distinction belongs to the view, not to
// which section you are in.
// Accounting's entry lives on the Collections screen, so its view is inside this door too.
const collectionsActive = computed(() => (browseView.value.mode !== "closed" && browseView.value.kind === "collection") || accountingOpen.value);
// Chats belonging to a collection (#2001). They ARE grid cells — the grid's own tally counts them
// with everything else — so what this adds is which of them are answerable behind this door, and
// that any exist at all while you are looking at the grid. The count is on the button rather than
// in its own control because it is not a thing to press: it is a property of what is behind it.
// The accessible name carries it too: a badge is `aria-hidden`, and a screen reader that only hears
// "Collections" is told less than the screen says.
const chatCount = computed(() => collectionChatCount());
const collectionsTitle = computed(() => {
  if (!chatCount.value) return t("tips.toolbar.collections");
  // "open here", not "running": a chat started as a DRAFT has its prompt typed and not submitted,
  // so calling it running says something the screen cannot back up (Codex, PR #2002).
  return chatCount.value === 1 ? t("tips.toolbar.collectionsOneChat") : t("tips.toolbar.collectionsChats", { count: chatCount.value });
});
const feedsActive = computed(() => browseView.value.mode !== "closed" && browseView.value.kind === "feed");
const filesActive = computed(() => route.name === "files");
// Inside the content section — which is what reveals the siblings below. Answered from the ROUTE
// rather than from "is some overlay open", so moving between them (collections → wiki → files)
// never blinks the row that got you there.
const inContent = computed(() => CONTENT_ROUTES.has(String(route.name)));
const wikiActive = computed(() => wikiOpen.value);
const prsActive = computed(() => prsOpen.value);
function showGrid(): void {
  void router.push("/terminals");
}
// The one switch between the two modes. Each is entered at its first place, and the office's is
// its documents: the same screen every time, where entering at the conversation showed whichever
// one the grid happened to hold, or a new one. What was open in the other is found as it was left.
function switchMode(): void {
  void router.push(inOffice.value ? "/terminals" : { name: OFFICE_DOCUMENTS_PLACE });
}
function showCollections(): void {
  browseGotoIndex("collection");
}
function showFeeds(): void {
  browseGotoIndex("feed");
}
// No cwd: from here the Files view opens on the workspace, where a terminal header's Files button
// opens on that terminal's own directory. The route carries the difference (`?cwd=`).
function showFiles(): void {
  filesGotoIndex(null);
}
function showWiki(): void {
  wikiGotoIndex();
}
// Grid-only shortcut to the dev worklog: the wiki filtered to the #worklog tag (the weekly
// dev-log pages the scheduled worklog task writes).
const gated = useGatedEntries();
usePaletteKeyAnywhere();
const features = computed(() => featureMenuEntries(gated.value));
onMounted(() => void listRooms());
function showWorklog(): void {
  wikiGotoTag(WORKLOG_TAG);
}
function showPrs(): void {
  githubGotoIndex();
}
// Beside PRs rather than behind the Collections door, for the same reason PRs is: a room is the
// record of what the terminals in the grid said to each other, not workspace content.
function showRooms(): void {
  roomsViewOpen();
}
const FEATURE_ACTIONS: Record<FeatureMenuEntry, () => void> = {
  rooms: showRooms,
  library: libraryViewOpen,
  blueprints: () => blueprintsViewOpen(),
  skills: skillsViewOpen,
  processes: processesViewOpen,
  worklog: showWorklog,
  usage: usageViewOpen,
  automations: automationsViewOpen,
};
</script>

<template>
  <!-- One bar on every screen. The name at its left end is the mode, and the switch between the
       two; its first group is that mode's places; what follows belongs to the place on screen; the
       right end is the same everywhere (plans/feat-office-toolbar-switch.md). -->
  <header class="flex h-10 flex-none items-center border-b border-border bg-panel px-4">
    <button
      type="button"
      data-testid="toolbar-mode-switch"
      class="-ml-1.5 flex flex-none cursor-pointer items-center gap-1 rounded-md border-0 bg-transparent px-1.5 py-1 text-fg hover:bg-hover"
      :data-tip="modeSwitchTip"
      :aria-label="modeSwitchTip"
      @click="switchMode"
    >
      <span data-testid="toolbar-brand" class="font-sans text-[14px] font-semibold tracking-[0.02em]">{{ placeName }}</span>
      <span class="material-symbols-outlined text-[16px] leading-none text-muted" aria-hidden="true">swap_horiz</span>
    </button>
    <nav class="ml-4 flex min-w-0 items-center gap-[3px] overflow-x-auto" :aria-label="t('tips.toolbar.views')">
      <!-- Both views: the pair that switches between them. Fenced off with a rule because it is
           the only group here that changes WHICH VIEW you are in — everything to its right acts
           within the current one, and a flat row of equal buttons hid that (#941). Same rule
           treatment as the status tally at the other end of the nav. -->
      <!-- In office mode the places are the office's own: chat, documents, collections. -->
      <OfficePlaces v-if="inOffice" :collections-active="collectionsActive" />
      <span
        v-else
        class="mr-1.5 inline-flex flex-none items-center gap-[3px] border-r border-border pr-2.5"
        role="group"
        :aria-label="t('tips.toolbar.switchView')"
      >
        <LauncherButton icon="grid_view" :title="t('tips.toolbar.gridTitle')" :label="t('tips.toolbar.gridLabel')" :active="onGridRoute" @click="showGrid" />
        <!-- What needs the user, over every project (#4225), with how many are waiting. -->
        <span class="relative inline-flex flex-none">
          <LauncherButton icon="inbox" :title="overviewTitle" :label="overviewTitle" :active="overviewOpen" @click="overviewViewOpen" />
          <span
            v-if="waitingCount"
            data-testid="overview-badge"
            class="pointer-events-none absolute right-px top-px box-border h-[14px] min-w-[14px] rounded-[7px] bg-amber px-[3px] font-sans text-[9px] font-bold leading-[14px] text-black"
            aria-hidden="true"
            >{{ waitingCount > 99 ? "99+" : waitingCount }}</span
          >
        </span>
        <!-- The way IN to the workspace's own data, beside the views it is a peer of — the content
             surfaces used to be reachable only from the single view (#886), which left them with
             no door at all once that view goes. One button here rather than four: the rest appear
             below once you are inside, so the row a terminal user sees does not grow by four.
             Same `database` icon as the cell header's collections pane (CellChromeButtons.vue), so
             the door and the pane read as one thing wherever you meet them. -->
        <!-- The badge says how many chats are answerable behind this door (#2001). They ARE grid
             cells — see the note on `chatCount` above — so this is not the only place they can be
             seen; what it adds while you are looking at the grid is that any exist at all. The one
             it is the ONLY witness for is a chat the grid could not take (a full grid drops the
             filing, `dropCollectionChat`), which has no cell to wear the collection's mark (#2020).
             The door wears the count, the way the bell wears its unread one. -->
        <span class="relative inline-flex flex-none">
          <LauncherButton icon="database" :title="collectionsTitle" :label="collectionsTitle" :active="collectionsActive" @click="showCollections" />
          <span
            v-if="chatCount"
            class="pointer-events-none absolute right-px top-px box-border h-[14px] min-w-[14px] rounded-[7px] bg-accent px-[3px] font-sans text-[9px] font-bold leading-[14px] text-on-accent"
            aria-hidden="true"
            >{{ chatCount > 99 ? "99+" : chatCount }}</span
          >
        </span>
      </span>
      <!-- The promoted favourites, right of the door they used to hide behind (#1984). They belong on
           THIS side of the fence and not with the buttons after it: pressing one leaves the view you
           are in, exactly as Grid and Collections do, where everything to the right acts within the
           current view. Their own rule, because they are the user's list rather than the app's pair.
           Nothing renders when none is promoted — the empty case has to leave the header, rule
           included, exactly as it was. -->
      <span
        v-if="pins.length && !inOffice"
        class="mr-1.5 inline-flex flex-none items-center gap-[3px] border-r border-border pr-2.5"
        role="group"
        :aria-label="t('tips.toolbar.pinned')"
      >
        <LauncherButton
          v-for="pin in pins"
          :key="toolbarPinKey(pin)"
          :icon="pin.icon || 'bookmark'"
          :title="pin.title"
          :label="pin.title"
          :active="pinActive(pin)"
          @click="browseGotoDetail(pin.kind, pin.slug)"
        />
      </span>
      <!-- The other content surfaces, revealed by being IN the section rather than always present.
           Same reasoning as the fence above: everything here acts within the view you are in. -->
      <template v-if="inContent && !inOffice">
        <LauncherButton icon="rss_feed" :title="t('tips.toolbar.feeds')" :label="t('tips.toolbar.feeds')" :active="feedsActive" @click="showFeeds" />
        <LauncherButton icon="menu_book" :title="t('tips.toolbar.wiki')" :label="t('tips.toolbar.wiki')" :active="wikiActive" @click="showWiki" />
        <LauncherButton icon="folder_open" :title="t('tips.toolbar.files')" :label="t('tips.toolbar.files')" :active="filesActive" @click="showFiles" />
      </template>
      <!-- The grid's OWN controls, and only while the grid is on screen. They act on cells the user
           cannot see once a full-screen overlay covers them — a new terminal appearing behind the
           wiki, an ordering change nobody watches — and the rate gauge below is status for a view
           that is not showing. The switch group above never hides, so this never strands anyone:
           Grid view brings the terminals back and these with them.
           Work under supervision: PRs and the worklog sit with the terminals rather than behind the
           Collections door, which is why they are not in CONTENT_ROUTES. -->
      <template v-if="onGridRoute">
        <LauncherButton
          v-if="gated.prs"
          icon="github:mark-github"
          :title="t('tips.toolbar.prs')"
          :label="t('tips.toolbar.prs')"
          :active="prsActive"
          @click="showPrs"
        />
        <FeatureMenu :entries="features" @select="FEATURE_ACTIONS[$event]()" />
        <LauncherButton
          icon="add"
          :title="addTerminalActive ? t('tips.toolbar.closeLaunch') : t('tips.toolbar.openLaunch')"
          :label="t('tips.toolbar.newTerminal')"
          :active="addTerminalActive"
          @click="emit('add-terminal')"
        />
        <SortModeMenu :mode="sortMode ?? 'manual'" @select="emit('set-sort', $event)" />
      </template>
      <span
        v-if="hasSummary && statusCounts && !inOffice"
        class="ml-1.5 inline-flex flex-none items-center gap-2 border-l border-border pl-2.5"
        role="img"
        :aria-label="t('tips.toolbar.gridStatus', { summary: summaryTitle })"
        :data-tip="summaryTitle"
      >
        <span v-if="statusCounts.blocked" class="inline-flex items-center gap-1 font-mono text-[12px] leading-none text-amber" aria-hidden="true">
          <span class="h-2 w-2 rounded-full bg-current" />{{ statusCounts.blocked }}
        </span>
        <!-- Green like every other `done` mark (#1307), but --ok rather than --done: this tally is
             INK on the toolbar, and --done is a fill colour that reads at 2.3:1 on a white panel.
             --ok is the same pairing --warn/--amber already make for the blocked count. -->
        <span v-if="statusCounts.done" class="inline-flex items-center gap-1 font-mono text-[12px] leading-none text-ok" aria-hidden="true">
          <span class="h-2 w-2 rounded-full bg-current" />{{ statusCounts.done }}
        </span>
        <span v-if="statusCounts.working" class="inline-flex items-center gap-1 font-mono text-[12px] leading-none text-muted" aria-hidden="true">
          <span class="h-2 w-2 rounded-full bg-current" />{{ statusCounts.working }}
        </span>
      </span>
      <RateLimitGauge v-if="onGridRoute && usageGauge" />
      <MachineLoadGauge v-if="onGridRoute && showLoadAverage" />
      <ServerLagGauge />
    </nav>
    <!-- Outside the nav: it scrolls sideways when narrow, which would clip the menu this opens. -->
    <OfficeBar v-if="inOffice" />
    <!-- The free middle of the bar, and the only part of it that gives way: at a narrow width the
         box shrinks, and below md it is left out rather than pushing the right-hand controls off. -->
    <div v-if="paletteSearchBox" class="hidden min-w-0 flex-1 justify-center px-2 md:flex">
      <PaletteSearchBox />
    </div>
    <!-- Grouped left to right: transient asks, status, view and sound, app-wide. The ones that come
         and go sit at the START of a group, so appearing or leaving never moves a permanent icon;
         the palette and Settings stay at the right end on every screen. -->
    <div class="ml-auto flex flex-none items-center">
      <div v-if="updateBadge" ref="updateRoot" class="relative flex-none">
        <button
          type="button"
          class="relative inline-flex h-[30px] w-[30px] cursor-pointer items-center justify-center rounded-md border-0 p-0 text-accent hover:bg-hover"
          :class="{ 'bg-selected': updateOpen }"
          :data-tip="updateBadge.text"
          :aria-label="t('tips.toolbar.updateAvailable')"
          :aria-expanded="updateOpen"
          aria-haspopup="true"
          @click="toggleUpdate"
        >
          <span class="material-symbols-outlined text-[19px] leading-none" aria-hidden="true">upgrade</span>
          <span class="absolute right-[5px] top-[5px] h-[6px] w-[6px] rounded-full bg-accent" aria-hidden="true" />
        </button>
        <div
          v-if="updateOpen"
          class="absolute right-0 top-full z-50 mt-1 w-64 rounded-md border border-border bg-panel p-3 text-[13px] text-fg shadow-lg"
          role="group"
          :aria-label="t('tips.toolbar.updateAvailable')"
        >
          <p class="mb-2 font-semibold">{{ t("tips.toolbar.updateNewer") }}</p>
          <template v-if="updateBadge.command">
            <p class="mb-1 text-muted">{{ t("tips.toolbar.updateRun") }}</p>
            <div class="flex items-center gap-2">
              <code class="min-w-0 flex-1 overflow-x-auto rounded bg-selected px-2 py-1 font-mono text-[12px] whitespace-nowrap">{{
                updateBadge.command
              }}</code>
              <button type="button" class="flex-none rounded border border-border px-2 py-1 text-[12px] hover:bg-selected" @click="copyUpdateCommand">
                {{ copied ? t("tips.toolbar.updateCopied") : t("tips.toolbar.updateCopy") }}
              </button>
            </div>
          </template>
          <p v-else class="text-muted">{{ updateBadge.text }}</p>
        </div>
      </div>
      <!-- Grid only: star this project on GitHub. It retires itself once starred (or once the
           user has opened the repo page), so it is a one-time ask rather than a fixture. -->
      <LauncherButton v-if="starVisible" icon="star" :title="starTitle" :label="starTitle" :active="starConfirming" @click="activateStar" />
      <NotificationBell :class="{ 'ml-2': updateBadge || starVisible }" />
      <RemoteHostControl />
      <!-- Zoomed-grid only: switch the expanded terminal's side panel between the cockpit roster and
           the thumbnail strip. -->
      <LauncherButton
        v-if="showViewToggle && onGridRoute"
        class="ml-2"
        :icon="listMode ? 'view_carousel' : 'view_agenda'"
        :title="listMode ? t('tips.toolbar.showStrip') : t('tips.toolbar.showRoster')"
        :label="listMode ? t('tips.toolbar.showStrip') : t('tips.toolbar.showRoster')"
        @click="emit('toggle-view')"
      />
      <LauncherButton
        :class="{ 'ml-2': !(showViewToggle && onGridRoute) }"
        :icon="soundButton.icon"
        :title="soundLabel"
        :label="soundLabel"
        :active="soundButton.active"
        :tone="soundButton.tone"
        :aria-pressed="soundEnabled"
        @click="toggleSound"
      />
      <LauncherButton
        class="ml-2"
        icon="keyboard_command_key"
        :title="t('commandPalette.open')"
        :label="t('commandPalette.open')"
        @click="openCommandPalette"
      />
      <!-- One press, no dialog: the help desk reads and answers, it edits nothing, so there is no
           change to warn about before it starts. -->
      <LauncherButton icon="help" :title="t('tips.toolbar.help')" :label="t('tips.toolbar.help')" data-testid="toolbar-help" @click="openHelp" />
      <LauncherButton icon="settings" :title="t('tips.toolbar.settings')" :label="t('tips.toolbar.settings')" @click="emit('settings')" />
    </div>
    <CommandPalette v-if="paletteOpen" />
  </header>
</template>
