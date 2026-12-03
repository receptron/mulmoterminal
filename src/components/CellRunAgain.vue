<script setup lang="ts">
import HostMark from "./HostMark.vue";
import { CELL_BTN } from "./cellChromeClasses";

// The header actions a command cell and a launcher cell share: where the program runs, and a way to run it again
// once it has ended. What "again" is called differs (re-run a command, relaunch a launcher), so the words are the cell's.
defineProps<{
  remoteHost?: string | null | undefined;
  finished: boolean;
  tip: string;
  label: string;
}>();
const emit = defineEmits<{ again: [] }>();
</script>

<template>
  <HostMark v-if="remoteHost" :host="remoteHost" />
  <button v-if="finished" class="cell-btn" :class="CELL_BTN" :data-tip="tip" :aria-label="label" @click="emit('again')">
    <span class="material-symbols-outlined" aria-hidden="true">refresh</span>
  </button>
</template>
