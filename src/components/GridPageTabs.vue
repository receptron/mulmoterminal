<script setup lang="ts">
// The tiled grid's page numbers, shown while it has more than one page and no cell is enlarged.
import { screenInFront } from "../composables/gridCover";
import { pressing } from "../composables/pressedControl";
defineProps<{ pages: number; page: number }>();
const emit = defineEmits<{ switch: [page: number] }>();
</script>

<template>
  <nav
    class="flex-none flex items-center gap-1 h-[30px] px-4 bg-panel border-b border-border"
    :inert="screenInFront || undefined"
    :aria-label="$t('tips.overlays.gridTabs')"
  >
    <button
      v-for="p in pages"
      :key="p"
      class="border border-border bg-base text-muted font-mono text-xs min-w-[28px] py-[3px] px-2 rounded-md cursor-pointer hover:bg-hover hover:text-fg aria-pressed:bg-hover aria-pressed:text-fg aria-pressed:border-accent"
      :aria-pressed="p - 1 === page"
      @click="pressing($event, () => emit('switch', p - 1))"
    >
      {{ p }}
    </button>
  </nav>
</template>
