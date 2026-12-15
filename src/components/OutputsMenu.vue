<script setup lang="ts">
// The header's Outputs menu (#4052): the newest files in the result folders this directory names
// under `outputs`, one click from the right pane. Built like MulmoMenu — fetched on a cwd change and
// held WITH the directory it was fetched for, so a list left standing across a re-root cannot open
// one project's file under another's name.
import { computed, onBeforeUnmount, ref, useTemplateRef, watch } from "vue";
import { useI18n } from "vue-i18n";
import AnchoredMenu from "./AnchoredMenu.vue";
import { LIST_MENU_ITEM_CLASS, LIST_MENU_PANEL_CLASS } from "./anchoredMenuClasses";
import { hasUnseenOutput, newestTime, outputsAnswerOf, type OutputFile } from "../../common/outputFiles";
import { isRecord } from "../../common/isRecord";
import { outputRows } from "./outputsMenuRows";
import { turnEnded } from "../composables/replyFilesRefresh";
import { openOutputFile } from "../composables/openOutputFile";
import { usePubSub } from "../composables/usePubSub";
import { fetchWithTimeout } from "../utils/fetchWithTimeout";
import { jsonBody } from "../jsonBody";
import type { AttentionStatus } from "./attentionStatus";

const { t } = useI18n();
const props = defineProps<{ cwd: string | null; session: string | null; attention?: AttentionStatus | null }>();

const listed = ref<{ cwd: string; declared: boolean; files: OutputFile[] } | null>(null);
// The newest time the person has had in front of them; null until the first answer for this cwd.
// A model so the terminal can keep it while its header, and this menu, are unmounted.
const seenMs = defineModel<number | null>("seen", { default: null });
const now = ref(Date.now());
let req = 0;

const menu = useTemplateRef<InstanceType<typeof AnchoredMenu>>("menu");

const current = computed(() => (listed.value !== null && listed.value.cwd === props.cwd ? listed.value : null));
const files = computed(() => current.value?.files ?? []);
const rows = computed(() => outputRows(files.value, now.value));
const unseen = computed(() => hasUnseenOutput(files.value, seenMs.value));

async function load(): Promise<void> {
  const reqId = ++req;
  const dir = props.cwd;
  if (!dir) {
    listed.value = null;
    return;
  }
  try {
    const res = await fetchWithTimeout(`/api/outputs?cwd=${encodeURIComponent(dir)}`);
    const answer = res.ok ? outputsAnswerOf(await jsonBody(res)) : null;
    if (reqId !== req) return;
    if (answer === null) {
      keepOnlyIfSameDir(dir);
      return;
    }
    listed.value = { cwd: dir, ...answer };
    if (seenMs.value === null) seenMs.value = newestTime(files.value) ?? 0;
  } catch {
    if (reqId === req) keepOnlyIfSameDir(dir);
  }
}

// A failed re-read keeps the last list this directory answered: a shell has no turn end, so the button
// is its only way to ask again, and dropping it would leave nothing to click once the server is back.
function keepOnlyIfSameDir(dir: string): void {
  if (listed.value?.cwd !== dir) listed.value = null;
}

watch(
  () => props.cwd,
  (_cwd, before) => {
    // The first run is a mount, perhaps a remount under the same cwd, whose seen mark the model kept.
    if (before !== undefined) {
      menu.value?.close();
      seenMs.value = null;
    }
    void load();
  },
  { immediate: true },
);
watch(
  () => props.attention ?? null,
  (after, before) => {
    if (turnEnded(before, after)) void load();
  },
);
// Settings writing `outputs` for this directory is announced here; a shell has no turn end to wait for.
const stopDirConfig = usePubSub().subscribe("dir-config", (data) => {
  if (isRecord(data) && data.cwd === props.cwd) void load();
});
onBeforeUnmount(stopDirConfig);

const isOpen = (): boolean => menu.value?.open === true;

// Only what the open menu shows counts as seen — including rows a re-read adds while it is open.
watch(
  rows,
  () => {
    if (!isOpen()) return;
    markSeen();
    void menu.value?.refit();
  },
  { flush: "post" },
);

function onToggle(wasOpen: boolean, toggle: () => void): void {
  toggle();
  if (wasOpen) return;
  now.value = Date.now();
  markSeen();
  void load();
}

function markSeen(): void {
  seenMs.value = Math.max(seenMs.value ?? 0, newestTime(files.value) ?? 0);
}

function pick(path: string): void {
  const dir = props.cwd;
  if (dir === null || current.value === null) return;
  openOutputFile(path, dir, props.session);
  menu.value?.leave();
}
</script>

<template>
  <AnchoredMenu
    v-if="current?.declared"
    ref="menu"
    item-selector='[role="menuitem"]'
    initial-focus="first"
    :panel-class="LIST_MENU_PANEL_CLASS"
    testid="outputs-menu"
    :label="t('outputsMenu.label')"
  >
    <template #trigger="{ open, toggle }">
      <!-- Icon only: it joins the Run / Skill / Mulmo triggers on a row a narrow tile cannot widen. -->
      <button
        class="relative inline-flex items-center border border-border bg-base text-secondary font-sans text-[12px] leading-none py-[5px] px-1.5 rounded-md cursor-pointer hover:bg-hover hover:text-fg aria-expanded:bg-hover aria-expanded:text-fg"
        :aria-expanded="open"
        aria-haspopup="menu"
        :aria-label="t('outputsMenu.label')"
        data-testid="outputs-menu-btn"
        :data-tip="t('outputsMenu.tip')"
        @click="onToggle(open, toggle)"
      >
        <span class="material-symbols-outlined" aria-hidden="true">photo_library</span>
        <span
          v-if="unseen"
          class="absolute -top-0.5 -right-0.5 h-2 w-2 rounded-full bg-accent"
          role="status"
          :aria-label="t('outputsMenu.unseen')"
          data-testid="outputs-menu-unseen"
        ></span>
      </button>
    </template>
    <!-- An item, though disabled, so an empty menu still takes focus and its keys (Tab, Escape) close it. -->
    <p
      v-if="rows.length === 0"
      role="menuitem"
      aria-disabled="true"
      tabindex="-1"
      class="m-0 px-3 py-2 font-sans text-[12px] text-dim"
      data-testid="outputs-menu-none"
    >
      {{ t("outputsMenu.none") }}
    </p>
    <button
      v-for="row in rows"
      :key="row.path"
      :class="LIST_MENU_ITEM_CLASS"
      role="menuitem"
      data-testid="outputs-menu-item"
      :data-tip="row.path"
      :aria-label="t('outputsMenu.open', { path: row.path })"
      @click="pick(row.path)"
    >
      <span class="material-symbols-outlined flex-none" aria-hidden="true">{{ row.icon }}</span>
      <span class="truncate">{{ row.name }}</span>
      <span class="ml-auto flex-none pl-3 text-[11px] text-dim">{{ row.folder }} · {{ row.age }}</span>
    </button>
  </AnchoredMenu>
</template>
