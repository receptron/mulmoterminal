<script setup lang="ts">
// A code block from the Preview, shown by the app before it is copied (#2615). The Preview is a file
// nobody sanitised, and its markup and styles can make a block look like something it is not; this
// dialog is outside it, and shows exactly the text the Copy button puts on the clipboard.
import { computed, ref } from "vue";
import { useI18n } from "vue-i18n";
import { lineCountOf } from "./previewCodeCopy";
import type { CodeBlockLookup } from "./previewCodeBlockApi";
import { revealHidden } from "../../common/hiddenCharacters";
import { useContinuesBelow } from "../composables/useContinuesBelow";
import { useCopyTextDialog } from "../composables/useCopyTextDialog";

const props = defineProps<{ lookup: CodeBlockLookup }>();
const emit = defineEmits<{ close: [] }>();
const { t } = useI18n();

const block = computed(() => (props.lookup.status === "found" ? props.lookup.block : null));
const modalEl = ref<HTMLElement | null>(null);
const box = ref<HTMLTextAreaElement>();
const { note, copy } = useCopyTextDialog({ modalEl, box, text: () => block.value?.text ?? null, startAt: "top", onClose: () => emit("close") });
// What the box shows: the file's text, with anything a text box would not draw written out.
const revealed = computed(() => revealHidden(block.value?.text ?? ""));
// Blanks or newlines can put part of the block below the fold; say so until the reader has seen the end.
const continuesBelow = useContinuesBelow(box, () => revealed.value.shown);
// The lines a paste makes: a CR alone is Enter there, as it is shown as a marker here.
const lineCount = computed(() => (block.value ? lineCountOf(block.value.text) : 0));

// Selecting by hand copies the box — with its `<U+XXXX>` markers, not the characters they stand for.
const noteText = computed(() => {
  if (note.value === "manual" && revealed.value.hidden > 0) return t("previewCodeCopy.manualMarked");
  return note.value ? t(`previewCodeCopy.${note.value}`) : "";
});
</script>

<template>
  <Teleport to="body">
    <div class="fixed inset-0 z-50 flex items-center justify-center bg-[rgba(0,0,0,0.45)] font-sans" @click.self="emit('close')">
      <div
        ref="modalEl"
        data-testid="preview-code-block"
        class="flex max-h-[80vh] w-[min(720px,92vw)] flex-col gap-2 rounded-lg bg-panel p-4 text-fg shadow-[0_10px_40px_rgba(0,0,0,0.5)]"
        role="dialog"
        aria-modal="true"
        :aria-label="t('previewCodeCopy.title')"
        tabindex="-1"
      >
        <div class="flex items-baseline gap-2">
          <span class="text-[13px] font-semibold">{{ t("previewCodeCopy.title") }}</span>
          <span v-if="block?.lang" class="font-mono text-[11px] text-muted">{{ block.lang }}</span>
          <span v-if="block" class="text-[11px] text-muted">{{ t("previewCodeCopy.lines", { count: lineCount }) }}</span>
          <span v-if="block && continuesBelow" role="status" data-testid="preview-code-block-below" class="text-[11px] font-semibold text-err">
            {{ t("previewCodeCopy.continuesBelow") }}
          </span>
        </div>
        <p v-if="block && revealed.hidden > 0" role="alert" data-testid="preview-code-block-hidden" class="text-[12px] text-err">
          {{ t("previewCodeCopy.hidden", { count: revealed.hidden }) }}
        </p>
        <p v-else class="text-[12px] text-muted" :role="block ? undefined : 'alert'">
          {{ block ? t("previewCodeCopy.hint") : t(`previewCodeCopy.${lookup.status}`) }}
        </p>
        <textarea
          v-if="block"
          ref="box"
          readonly
          data-testid="preview-code-block-text"
          class="h-[50vh] w-full resize-none rounded border border-border bg-deep p-2 font-mono text-[12px] text-fg"
          :value="revealed.shown"
        />
        <div class="flex items-center justify-end gap-2">
          <span role="status" class="mr-auto text-[12px] text-muted">{{ noteText }}</span>
          <button
            v-if="block"
            type="button"
            data-testid="preview-code-block-copy"
            class="rounded border border-border px-3 py-1 text-[12px] hover:bg-hover"
            @click="copy"
          >
            {{ t("previewCodeCopy.copy") }}
          </button>
          <button type="button" class="rounded border border-border px-3 py-1 text-[12px] hover:bg-hover" @click="emit('close')">
            {{ t("previewCodeCopy.close") }}
          </button>
        </div>
      </div>
    </div>
  </Teleport>
</template>
