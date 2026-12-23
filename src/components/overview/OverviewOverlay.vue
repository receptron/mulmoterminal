<script setup lang="ts">
// Everything waiting on the user, over every project (#4225). Opened from the toolbar.
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import FullScreenOverlay from "../FullScreenOverlay.vue";
import OverviewPane from "./OverviewPane.vue";
import { useOverviewView } from "../../composables/useOverviewView";
import { useEscapeToClose } from "../../composables/useEscapeToClose";

const { t } = useI18n();
const { isOpen, close } = useOverviewView();

// A shortcut opens this over a terminal that still has the keyboard, and an Enter meant for a card here
// would answer the dialog in that one.
const title = ref<HTMLElement | null>(null);
let focusedBefore: Element | null = null;
watch(
  isOpen,
  async (open) => {
    if (!open) return;
    focusedBefore = document.activeElement;
    await nextTick();
    title.value?.focus();
  },
  { immediate: true },
);

// The grid goes on under it, and a terminal there can take the keyboard late: as an enlarging one settles, or as a
// new one attaches.
function keepKeyboard({ target, relatedTarget }: FocusEvent): void {
  if (!isOpen.value || !(target instanceof HTMLElement) || !target.closest(".xterm")) return;
  const holder = relatedTarget instanceof HTMLElement && !relatedTarget.closest(".xterm") ? relatedTarget : title.value;
  holder?.focus();
}
onMounted(() => document.addEventListener("focusin", keepKeyboard));
onBeforeUnmount(() => document.removeEventListener("focusin", keepKeyboard));

// Only once this is closed: until then `keepKeyboard` takes the keyboard back from a terminal.
async function dismiss(): Promise<void> {
  await close();
  if (isOpen.value) return;
  if (focusedBefore instanceof HTMLElement && focusedBefore.isConnected) focusedBefore.focus();
}
useEscapeToClose(isOpen, () => void dismiss());
</script>

<template>
  <FullScreenOverlay :open="isOpen" :region-label="t('overview.title')" :close-label="t('overview.close')" @close="dismiss">
    <template #header>
      <h1 ref="title" tabindex="-1" class="m-0 font-sans text-[14px] font-[650] text-fg outline-none">{{ t("overview.title") }}</h1>
    </template>
    <OverviewPane />
  </FullScreenOverlay>
</template>
