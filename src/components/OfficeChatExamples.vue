<script setup lang="ts">
// The examples in an office chat nothing has been said in. Shown only while the message box is
// empty: choosing one fills the box, and it must never replace what the user typed there.
import OfficeGuide from "./OfficeGuide.vue";

defineProps<{
  /** Nothing said and nothing sent in this conversation. */
  empty: boolean;
  draft: string;
}>();
const emit = defineEmits<{ start: [request: string] }>();
</script>

<template>
  <OfficeGuide v-if="empty && draft === ''" place="documents" :empty="true" @start="(request: string) => emit('start', request)" />
</template>
