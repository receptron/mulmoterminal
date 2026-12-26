<script setup lang="ts">
import { computed, ref } from "vue";
import { useI18n } from "vue-i18n";
import { useCopyTextDialog } from "../composables/useCopyTextDialog";

/** `text` is null when the output could not be read. */
const props = defineProps<{ text: string | null }>();
const emit = defineEmits<{ close: [] }>();
const { t } = useI18n();

const modalEl = ref<HTMLElement | null>(null);
const box = ref<HTMLTextAreaElement>();
const { note, copy } = useCopyTextDialog({ modalEl, box, text: () => props.text ?? "", startAt: "bottom", onClose: () => emit("close") });

const message = computed(() => {
  if (props.text === null) return t("terminalHistory.failed");
  return props.text === "" ? t("terminalHistory.empty") : t("terminalHistory.hint");
});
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
            @click="copy"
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
