<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref } from "vue";
import { useI18n } from "vue-i18n";
import { modalKeydownHandler } from "../composables/useModalKeyboard";
import { MODAL_FOCUSABLE } from "../utils/focusTrap";
import { clipboardAvailable } from "./codeBlockCopy";

/** `text` is null when the output could not be read. */
const props = defineProps<{ text: string | null }>();
const emit = defineEmits<{ close: [] }>();
const { t } = useI18n();

const COPIED_NOTE_MS = 2500;
const modalEl = ref<HTMLElement | null>(null);
const box = ref<HTMLTextAreaElement>();
const note = ref<"copied" | "manual" | null>(null);
let noteTimer: ReturnType<typeof setTimeout> | undefined;

const message = computed(() => {
  if (props.text === null) return t("terminalHistory.failed");
  return props.text === "" ? t("terminalHistory.empty") : t("terminalHistory.hint");
});

const onKeydown = modalKeydownHandler({ modalEl, onClose: () => emit("close"), trapSelector: MODAL_FOCUSABLE });
const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;

onMounted(async () => {
  document.addEventListener("keydown", onKeydown);
  await nextTick();
  if (!box.value) return modalEl.value?.focus();
  box.value.focus();
  box.value.setSelectionRange(box.value.value.length, box.value.value.length);
  box.value.scrollTop = box.value.scrollHeight;
});
onUnmounted(() => {
  document.removeEventListener("keydown", onKeydown);
  clearTimeout(noteTimer);
  opener?.focus();
});

// Without the Clipboard API (plain http from another machine) the text is selected for the user's own copy key.
async function copyAll(): Promise<void> {
  clearTimeout(noteTimer);
  try {
    if (!clipboardAvailable()) throw new Error("no clipboard");
    await navigator.clipboard.writeText(props.text ?? "");
    note.value = "copied";
    noteTimer = setTimeout(() => (note.value = null), COPIED_NOTE_MS);
  } catch {
    note.value = "manual";
    box.value?.focus();
    box.value?.select();
  }
}
</script>

<template>
  <Teleport to="body">
    <div class="fixed inset-0 z-50 flex items-center justify-center bg-[rgba(0,0,0,0.45)] font-sans" @click.self="emit('close')">
      <div
        ref="modalEl"
        data-testid="terminal-history"
        class="flex max-h-[92vh] w-[min(1200px,94vw)] flex-col gap-2 rounded-lg bg-panel p-4 text-fg shadow-[0_10px_40px_rgba(0,0,0,0.5)]"
        role="dialog"
        aria-modal="true"
        :aria-label="t('terminalHistory.title')"
        tabindex="-1"
      >
        <span class="text-[13px] font-semibold">{{ t("terminalHistory.title") }}</span>
        <p class="text-[12px] text-muted" :role="text === null ? 'alert' : undefined">{{ message }}</p>
        <textarea
          v-if="text"
          ref="box"
          readonly
          spellcheck="false"
          data-testid="terminal-history-text"
          class="h-[75vh] w-full resize-none rounded border border-border bg-deep p-2 font-mono text-[12px] text-fg"
          :aria-label="t('terminalHistory.title')"
          :value="text"
        />
        <div class="flex items-center justify-end gap-2">
          <span role="status" class="mr-auto text-[12px] text-muted">{{ note ? t(`terminalHistory.${note}`) : "" }}</span>
          <button
            v-if="text"
            type="button"
            data-testid="terminal-history-copy"
            class="cursor-pointer rounded border border-border bg-transparent px-3 py-1 text-[12px] text-fg hover:bg-hover"
            @click="copyAll"
          >
            {{ t("terminalHistory.copyAll") }}
          </button>
          <button
            type="button"
            data-testid="terminal-history-close"
            class="cursor-pointer rounded border border-border bg-transparent px-3 py-1 text-[12px] text-fg hover:bg-hover"
            @click="emit('close')"
          >
            {{ t("terminalHistory.close") }}
          </button>
        </div>
      </div>
    </div>
  </Teleport>
</template>
