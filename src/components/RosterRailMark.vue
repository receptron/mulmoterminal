<script setup lang="ts">
// What a session wears in the folded roster: its burner while it works, else its status dot. The rail
// item around it says both in words.
import BurnerMark from "./BurnerMark.vue";
import type { AttentionStatus } from "./attentionStatus";
import type { Burner } from "./burner";
import { STATUS_DOT_CLASS } from "./statusDot";

defineProps<{ status: AttentionStatus; burner: Burner | null; still: boolean }>();
</script>

<template>
  <BurnerMark v-if="burner" :burner="burner" :still="still" decorative />
  <span v-else data-testid="cockpit-rail-dot" class="h-2.5 w-2.5 rounded-full" :class="STATUS_DOT_CLASS[status]" aria-hidden="true" />
</template>
