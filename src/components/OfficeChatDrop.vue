<script setup lang="ts">
// Over the office chat: where a file can be dropped, and once it is in the workspace, what to do
// with it. Takes no pointer events itself, so a drag reaches the chat underneath, which carries
// the drop zone; only the card answers clicks, and it takes a dropped file too, since a drag
// released on it never reaches the chat.
import { computed, nextTick, ref } from "vue";
import { useI18n } from "vue-i18n";
import type { OfficeChatDrop } from "../composables/useOfficeChatDrop";
import { officeDropFailureKey } from "./officeAttachUpload";
import { dropSuggestions, type DropSuggestion } from "./officeDropSuggestions";

const props = defineProps<{ drop: OfficeChatDrop }>();
const emit = defineEmits<{ start: [request: string] }>();
const { t } = useI18n();

const ICONS: Record<DropSuggestion, string> = {
  chart: "bar_chart",
  figures: "functions",
  tidyTable: "table",
  summarise: "short_text",
  report: "description",
  actions: "checklist",
  summariseSlides: "slideshow",
  newDeck: "co_present",
  describe: "image_search",
  toTable: "table_view",
  askAbout: "help",
};

const state = computed(() => props.drop.state.value);
const dragging = computed(() => props.drop.dragging.value);
const saved = computed(() => (state.value.phase === "saved" ? state.value : null));
const suggestions = computed(() => (saved.value ? dropSuggestions(saved.value.name) : []));
// The chosen button goes with the card, so the focus moves to the chat's box beside it in this cell.
// ChatView exposes no focus of its own outside its start slot, which is not shown mid-conversation.
const root = ref<HTMLElement | null>(null);
const focusChatInput = (): void => {
  const input = root.value?.parentElement?.querySelector('[data-testid="chat-input"]');
  if (input instanceof HTMLElement) input.focus();
};
const choose = (key: DropSuggestion): void => {
  if (!saved.value) return;
  emit("start", t(`officeDrop.suggest.${key}.ask`, { path: saved.value.path }));
  props.drop.dismiss();
  void nextTick(focusChatInput);
};
</script>

<template>
  <div ref="root" class="pointer-events-none absolute inset-0 z-[15] font-sans text-fg">
    <input :ref="drop.bindFileInput" type="file" class="hidden" data-testid="office-drop-input" @change="drop.picked()" />
    <div
      v-if="state.phase !== 'idle'"
      data-testid="office-drop-card"
      role="status"
      class="pointer-events-auto absolute inset-x-3 top-3 flex flex-col gap-2 rounded border border-border bg-panel p-3 shadow-lg"
      v-on="drop.handlers"
    >
      <div class="flex items-start gap-2 text-[13px]">
        <span class="min-w-0 flex-auto">
          <template v-if="state.phase === 'uploading'">{{ t("officeDrop.uploading", { name: state.name }) }}</template>
          <template v-else-if="state.phase === 'saved'">
            {{ t("officeDrop.saved", { name: state.name }) }}
            <span v-if="state.unconvertedSlides" data-testid="office-drop-slides-note" class="mt-1 block text-[12px] text-dim">{{
              t("officeDrop.slidesUnconverted")
            }}</span>
          </template>
          <template v-else>{{ t(`officeDrop.${officeDropFailureKey(state.status)}`) }}</template>
        </span>
        <button
          type="button"
          data-testid="office-drop-close"
          class="flex flex-none cursor-pointer items-center border-0 bg-transparent p-0.5 text-dim hover:text-fg"
          :aria-label="t('officeDrop.close')"
          @click="drop.dismiss()"
        >
          <span class="material-symbols-outlined text-[16px] leading-none" aria-hidden="true">close</span>
        </button>
      </div>
      <div v-if="suggestions.length > 0" class="flex flex-wrap gap-1.5">
        <button
          v-for="key in suggestions"
          :key="key"
          type="button"
          :data-testid="`office-drop-suggest-${key}`"
          class="flex cursor-pointer items-center gap-1 rounded-full border border-border bg-transparent px-2.5 py-1 text-[12px] text-fg hover:bg-hover"
          @click="choose(key)"
        >
          <span class="material-symbols-outlined text-[15px] leading-none text-dim" aria-hidden="true">{{ ICONS[key] }}</span>
          <span>{{ t(`officeDrop.suggest.${key}.title`) }}</span>
        </button>
      </div>
    </div>
    <!-- Drawn over the card, never in its place: a card removed mid-drag never gets the leave
         that balances its enter, and the overlay would outlive a cancelled drag. It takes no
         pointer events, so the drag still lands on the card or the chat. -->
    <div
      v-if="dragging"
      data-testid="office-drop-overlay"
      class="absolute inset-2 flex items-center justify-center rounded border-2 border-dashed border-accent bg-base/85 p-6 text-center text-[14px]"
    >
      {{ t("officeDrop.overlay") }}
    </div>
  </div>
</template>
