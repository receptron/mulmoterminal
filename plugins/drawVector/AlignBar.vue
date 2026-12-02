<script setup lang="ts">
import { useI18n } from "vue-i18n";
import { ALIGN_EDGES, DISTRIBUTE_AXES, MIN_TO_ALIGN, MIN_TO_DISTRIBUTE, type AlignEdge, type DistributeAxis } from "./align";
import { DRAW_MESSAGES } from "./i18n";

// Offered for a selection of top-level objects: align needs two, distribute three.
defineProps<{ count: number }>();
const emit = defineEmits<{ align: [edge: AlignEdge]; distribute: [axis: DistributeAxis] }>();

const { t } = useI18n({ messages: DRAW_MESSAGES });

const EDGE_ICONS: Record<AlignEdge, string> = {
  left: "align_horizontal_left",
  centre: "align_horizontal_center",
  right: "align_horizontal_right",
  top: "align_vertical_top",
  middle: "align_vertical_center",
  bottom: "align_vertical_bottom",
};
const AXIS_ICONS: Record<DistributeAxis, string> = { horizontal: "horizontal_distribute", vertical: "vertical_distribute" };
</script>

<template>
  <div v-if="count >= MIN_TO_ALIGN" class="flex flex-wrap items-center gap-1" role="group" :aria-label="t('drawVector.align.title')" data-testid="draw-align">
    <button
      v-for="edge in ALIGN_EDGES"
      :key="edge"
      type="button"
      :data-testid="`draw-align-${edge}`"
      class="ek-tool"
      :title="t(`drawVector.align.${edge}`)"
      :aria-label="t(`drawVector.align.${edge}`)"
      @click="emit('align', edge)"
    >
      <span class="material-symbols-outlined" aria-hidden="true">{{ EDGE_ICONS[edge] }}</span>
    </button>
    <button
      v-for="axis in DISTRIBUTE_AXES"
      :key="axis"
      type="button"
      :data-testid="`draw-distribute-${axis}`"
      class="ek-tool"
      :disabled="count < MIN_TO_DISTRIBUTE"
      :title="t(`drawVector.align.${axis}`)"
      :aria-label="t(`drawVector.align.${axis}`)"
      @click="emit('distribute', axis)"
    >
      <span class="material-symbols-outlined" aria-hidden="true">{{ AXIS_ICONS[axis] }}</span>
    </button>
  </div>
</template>
