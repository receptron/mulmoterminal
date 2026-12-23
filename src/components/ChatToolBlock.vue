<script setup lang="ts">
// One run of tools in the chat: a line naming what ran, and its output once opened. Which runs are
// open is the chat's to remember, since a read replaces the turn a run belongs to.
import CutHere from "./CutHere.vue";
import OmittedToolRows from "./OmittedToolRows.vue";
import { isOmissionBlock, toolBlockLabel, type TranscriptBlock } from "./transcriptBlocks";

defineProps<{ block: TranscriptBlock; open: boolean }>();
defineEmits<{ toggle: [] }>();
</script>

<template>
  <div class="min-w-0 text-[11px] text-dim">
    <OmittedToolRows v-if="isOmissionBlock(block)" :block="block" />
    <button
      v-else
      type="button"
      data-testid="chat-tool-toggle"
      class="flex w-full cursor-pointer items-center gap-1 border-0 bg-transparent p-0 text-left text-[11px] text-dim hover:text-fg"
      :aria-expanded="open"
      @click="$emit('toggle')"
    >
      <span class="material-symbols-outlined text-[16px]" aria-hidden="true">{{ open ? "expand_more" : "chevron_right" }}</span>
      <span class="min-w-0 flex-1 truncate">{{ toolBlockLabel(block) }}</span>
    </button>
    <template v-if="open">
      <template v-for="(row, rowIndex) in block.rows" :key="rowIndex">
        <pre class="m-0 mt-1 overflow-x-auto whitespace-pre font-mono text-[11px] leading-[1.45]">{{ row.text }}</pre>
        <CutHere v-if="row.clipped" />
      </template>
    </template>
  </div>
</template>
