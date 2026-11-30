<script setup lang="ts">
import { computed, ref } from "vue";
import { useI18n } from "vue-i18n";
import type { Layer, LayerKind } from "./layers";
import { COMPOSE_MESSAGES } from "./i18n";

const props = defineProps<{
  /** Bottom first, as the document keeps them; the panel shows them top first. */
  layers: readonly Layer[];
  selected: number | null;
  disabled: boolean;
}>();
const emit = defineEmits<{
  select: [index: number];
  move: [from: number, to: number];
  toggle: [index: number, field: "visible" | "locked"];
  duplicate: [index: number];
  remove: [index: number];
}>();

const { t } = useI18n({ messages: COMPOSE_MESSAGES });

const KIND_ICONS: Record<LayerKind, string> = { image: "image", text: "title", shape: "category", fill: "format_color_fill" };

const rows = computed(() => props.layers.map((layer, index) => ({ layer, index })).reverse());
const dragged = ref<number | null>(null);
const selectedLayer = computed(() => (props.selected === null ? undefined : props.layers[props.selected]));

function drop(target: number) {
  if (dragged.value !== null && dragged.value !== target) emit("move", dragged.value, target);
  dragged.value = null;
}

/** Up the panel is up the stack: towards the end of the bottom-first list. */
function shift(direction: 1 | -1) {
  if (props.selected !== null) emit("move", props.selected, props.selected + direction);
}
</script>

<template>
  <section class="flex flex-col gap-1" data-testid="compose-layer-panel">
    <h3 class="text-xs font-semibold uppercase tracking-wide text-gray-500">{{ t("composeLayers.layers.title") }}</h3>
    <ul class="flex flex-col rounded border border-gray-200" :aria-label="t('composeLayers.layers.title')">
      <li
        v-for="{ layer, index } in rows"
        :key="layer.name"
        :data-testid="`compose-layer-${index}`"
        class="flex items-center gap-1 border-b border-gray-100 px-1 py-0.5 last:border-b-0"
        :class="[index === selected ? 'bg-blue-50' : 'hover:bg-gray-50', dragged === index ? 'opacity-50' : '']"
        :draggable="!disabled"
        @dragstart="dragged = index"
        @dragend="dragged = null"
        @dragover.prevent
        @drop.prevent="drop(index)"
      >
        <span class="material-symbols-outlined cursor-grab text-base text-gray-400" aria-hidden="true">drag_indicator</span>
        <button
          type="button"
          :data-testid="`compose-layer-visible-${index}`"
          class="inline-flex rounded p-0.5 hover:bg-gray-200 disabled:opacity-50"
          :aria-pressed="layer.visible"
          :aria-label="t('composeLayers.layers.visible', { name: layer.name })"
          :disabled="disabled"
          @click="emit('toggle', index, 'visible')"
        >
          <span class="material-symbols-outlined text-base" aria-hidden="true">{{ layer.visible ? "visibility" : "visibility_off" }}</span>
        </button>
        <button
          type="button"
          :data-testid="`compose-layer-locked-${index}`"
          class="inline-flex rounded p-0.5 hover:bg-gray-200 disabled:opacity-50"
          :aria-pressed="layer.locked === true"
          :aria-label="t('composeLayers.layers.locked', { name: layer.name })"
          :disabled="disabled"
          @click="emit('toggle', index, 'locked')"
        >
          <span class="material-symbols-outlined text-base" aria-hidden="true">{{ layer.locked ? "lock" : "lock_open" }}</span>
        </button>
        <button
          type="button"
          :data-testid="`compose-layer-select-${index}`"
          class="flex min-w-0 flex-1 items-center gap-1 truncate rounded px-1 text-left disabled:opacity-50"
          :aria-pressed="index === selected"
          :disabled="disabled"
          @click="emit('select', index)"
        >
          <span class="material-symbols-outlined text-base text-gray-500" aria-hidden="true">{{ KIND_ICONS[layer.kind] }}</span>
          <span class="truncate" :class="layer.visible ? '' : 'text-gray-400'">{{ layer.name }}</span>
        </button>
      </li>
    </ul>
    <div v-if="selectedLayer && selected !== null" class="flex flex-wrap gap-2">
      <button
        type="button"
        data-testid="compose-layer-forward"
        class="inline-flex items-center gap-1 rounded border border-gray-300 px-2 py-1 hover:bg-gray-100 disabled:opacity-50"
        :disabled="disabled || selected === layers.length - 1"
        @click="shift(1)"
      >
        <span class="material-symbols-outlined" aria-hidden="true">arrow_upward</span>{{ t("composeLayers.layers.forward") }}
      </button>
      <button
        type="button"
        data-testid="compose-layer-backward"
        class="inline-flex items-center gap-1 rounded border border-gray-300 px-2 py-1 hover:bg-gray-100 disabled:opacity-50"
        :disabled="disabled || selected === 0"
        @click="shift(-1)"
      >
        <span class="material-symbols-outlined" aria-hidden="true">arrow_downward</span>{{ t("composeLayers.layers.backward") }}
      </button>
      <button
        type="button"
        data-testid="compose-layer-duplicate"
        class="inline-flex items-center gap-1 rounded border border-gray-300 px-2 py-1 hover:bg-gray-100 disabled:opacity-50"
        :disabled="disabled"
        @click="emit('duplicate', selected)"
      >
        <span class="material-symbols-outlined" aria-hidden="true">content_copy</span>{{ t("composeLayers.layers.duplicate") }}
      </button>
      <button
        type="button"
        data-testid="compose-layer-remove"
        class="inline-flex items-center gap-1 rounded border border-gray-300 px-2 py-1 hover:bg-gray-100 disabled:opacity-50"
        :disabled="disabled"
        @click="emit('remove', selected)"
      >
        <span class="material-symbols-outlined" aria-hidden="true">delete</span>{{ t("composeLayers.layers.remove") }}
      </button>
    </div>
  </section>
</template>
