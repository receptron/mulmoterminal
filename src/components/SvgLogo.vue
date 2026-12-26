<script setup lang="ts">
// The frame of a logo that no icon font carries: its paths go in the slot.
defineProps<{ viewBox: string }>();
</script>

<template>
  <!-- 1em, so the caller sizes it with the same text-[..] it would give a Material Symbol. -->
  <svg class="inline-block size-[1em] flex-none" :viewBox="viewBox" fill="currentColor" aria-hidden="true">
    <slot />
  </svg>
</template>
