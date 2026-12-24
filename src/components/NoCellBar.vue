<script setup lang="ts">
// Sessions that started but got no terminal, as the grid was full (#4289). Over every screen: they can be started from any,
// and the answer can come after the user has left it.
import { computed, watch } from "vue";
import { useI18n } from "vue-i18n";
import { chatsNotOpened, chatsWithoutCell, dismissWithoutCell, gotCell, uncheckedChats } from "../composables/chatsWithoutCell";
import { paletteTerminals } from "../composables/commandPalette";
import { useDialogInReach } from "../composables/dialogInReach";
import { openingWithoutCell, openWithoutCell } from "../composables/openWithoutCell";

const { t } = useI18n();
const full = computed(() => paletteTerminals.value?.full() ?? true);
const count = computed(() => chatsWithoutCell.value.length);
const lines = computed(() => {
  const { ended, elsewhere } = chatsNotOpened.value;
  const unchecked = chatsWithoutCell.value.filter((chat) => uncheckedChats.value.includes(chat)).length;
  return [
    ...(count.value > 0 ? [t(full.value ? "noCell.full" : "noCell.room", { count: count.value }, count.value)] : []),
    ...(ended > 0 ? [t("noCell.ended", { count: ended }, ended)] : []),
    ...(elsewhere > 0 ? [t("noCell.elsewhere", { count: elsewhere }, elsewhere)] : []),
    ...(unchecked > 0 ? [t("noCell.unchecked", { count: unchecked }, unchecked)] : []),
  ];
});

const dialogInReach = useDialogInReach(computed(() => lines.value.length > 0));

watch(() => paletteTerminals.value?.openSessionIds() ?? [], gotCell);
</script>

<template>
  <!-- Hidden during a modal: closing a terminal, which makes room, can ask in a cell this would cover. -->
  <div role="status" aria-live="polite">
    <div
      v-if="lines.length > 0"
      v-show="!dialogInReach"
      data-testid="no-cell"
      class="fixed bottom-14 left-1/2 z-50 flex w-max max-w-[min(640px,calc(100vw-32px))] -translate-x-1/2 flex-wrap items-center gap-2 rounded-lg border border-border bg-panel px-4 py-2 font-sans text-[13px] text-fg shadow-lg"
    >
      <span class="material-symbols-outlined text-muted" aria-hidden="true">grid_view</span>
      <span class="min-w-0 flex-1 basis-[16rem]"
        ><span v-for="line in lines" :key="line" data-testid="no-cell-line" class="block">{{ line }}</span></span
      >
      <span class="flex gap-2">
        <button
          v-if="count > 0"
          type="button"
          data-testid="no-cell-open"
          class="h-[26px] cursor-pointer rounded-md border border-accent bg-base px-2.5 py-1 text-[12px] text-fg enabled:hover:bg-hover disabled:cursor-default disabled:opacity-40"
          :disabled="full || openingWithoutCell"
          @click="openWithoutCell"
        >
          {{ t("noCell.open") }}
        </button>
        <button
          type="button"
          data-testid="no-cell-dismiss"
          class="h-[26px] cursor-pointer rounded-md border border-border bg-base px-2.5 py-1 text-[12px] text-secondary hover:bg-hover hover:text-fg"
          @click="dismissWithoutCell"
        >
          {{ t("noCell.dismiss") }}
        </button>
      </span>
    </div>
  </div>
</template>
