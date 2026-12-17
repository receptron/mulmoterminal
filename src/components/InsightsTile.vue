<script setup lang="ts">
// A headline number on the insights dashboard (#4124), with one line of context under it.
defineProps<{ label: string; value: string; detail?: string | undefined }>();
</script>

<template>
  <div class="flex min-w-0 flex-col rounded-lg border border-border bg-panel px-3 py-2">
    <span class="text-[11px] text-muted">{{ label }}</span>
    <span class="text-[22px] font-[650] text-fg tabular-nums">{{ value }}</span>
    <span v-if="detail" class="text-[11px] text-secondary">{{ detail }}</span>
  </div>
</template>
