<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import type { ObjectKind } from "./objects";
import { samePath, type TreePath, type TreeRow } from "./tree";
import { DRAW_MESSAGES } from "./i18n";

const props = defineProps<{ rows: readonly TreeRow[]; selection: readonly TreePath[] }>();
const emit = defineEmits<{
  select: [path: TreePath, additive: boolean];
  toggle: [path: TreePath, field: "visible" | "locked"];
  move: [path: TreePath, direction: 1 | -1];
}>();

const { t } = useI18n({ messages: DRAW_MESSAGES });

const KIND_ICONS: Record<ObjectKind, string> = {
  path: "gesture",
  rect: "rectangle",
  ellipse: "circle",
  line: "horizontal_rule",
  polygon: "hexagon",
  text: "title",
  group: "folder",
};
// Each level of the tree is indented by this much.
const INDENT_REM = 1;

const isSelected = (path: TreePath): boolean => props.selection.some((chosen) => samePath(chosen, path));
const rowId = (path: TreePath): string => path.join("-");
/** The one selected object, for the up / down buttons. */
const only = computed(() => (props.selection.length === 1 ? props.selection[0] : undefined));
/** Where the one selected object is in its own stack: up is towards the end of the bottom-first list. */
const place = computed(() => {
  const path = only.value;
  const index = path?.at(-1);
  if (!path || index === undefined) return null;
  const parent = path.slice(0, -1);
  const siblings = props.rows.filter((row) => row.path.length === path.length && samePath(row.path.slice(0, -1), parent)).length;
  return { atTop: index === siblings - 1, atBottom: index === 0 };
});
</script>

<template>
  <section class="flex flex-col gap-1" data-testid="draw-tree">
    <h3 class="text-xs font-semibold uppercase tracking-wide text-gray-500">{{ t("drawVector.tree.title") }}</h3>
    <ul class="flex flex-col rounded border border-gray-200" :aria-label="t('drawVector.tree.title')">
      <li
        v-for="row in rows"
        :key="rowId(row.path)"
        :data-testid="`draw-row-${rowId(row.path)}`"
        class="flex items-center gap-1 border-b border-gray-100 px-1 py-0.5 last:border-b-0"
        :class="isSelected(row.path) ? 'bg-blue-50' : 'hover:bg-gray-50'"
        :style="{ paddingLeft: `${row.depth * INDENT_REM + 0.25}rem` }"
      >
        <button
          type="button"
          :data-testid="`draw-row-visible-${rowId(row.path)}`"
          class="inline-flex rounded p-0.5 hover:bg-gray-200"
          :aria-pressed="row.object.visible"
          :aria-label="t('drawVector.tree.visible', { name: row.object.name })"
          @click="emit('toggle', row.path, 'visible')"
        >
          <span class="material-symbols-outlined text-base" aria-hidden="true">{{ row.object.visible ? "visibility" : "visibility_off" }}</span>
        </button>
        <button
          type="button"
          :data-testid="`draw-row-locked-${rowId(row.path)}`"
          class="inline-flex rounded p-0.5 hover:bg-gray-200"
          :aria-pressed="row.object.locked === true"
          :aria-label="t('drawVector.tree.locked', { name: row.object.name })"
          @click="emit('toggle', row.path, 'locked')"
        >
          <span class="material-symbols-outlined text-base" aria-hidden="true">{{ row.object.locked ? "lock" : "lock_open" }}</span>
        </button>
        <button
          type="button"
          :data-testid="`draw-row-select-${rowId(row.path)}`"
          class="flex min-w-0 flex-1 items-center gap-1 truncate rounded px-1 text-left"
          :aria-pressed="isSelected(row.path)"
          @click="emit('select', row.path, $event.shiftKey)"
        >
          <span class="material-symbols-outlined text-base text-gray-500" aria-hidden="true">{{ KIND_ICONS[row.object.kind] }}</span>
          <span class="truncate" :class="row.object.visible ? '' : 'text-gray-400'">{{ row.object.name }}</span>
        </button>
      </li>
    </ul>
    <div v-if="only" class="flex flex-wrap gap-2">
      <button
        type="button"
        data-testid="draw-move-up"
        class="inline-flex items-center gap-1 rounded border border-gray-300 px-2 py-1 hover:bg-gray-100 disabled:opacity-50"
        :disabled="place?.atTop"
        @click="emit('move', only, 1)"
      >
        <span class="material-symbols-outlined" aria-hidden="true">arrow_upward</span>{{ t("drawVector.tree.up") }}
      </button>
      <button
        type="button"
        data-testid="draw-move-down"
        class="inline-flex items-center gap-1 rounded border border-gray-300 px-2 py-1 hover:bg-gray-100 disabled:opacity-50"
        :disabled="place?.atBottom"
        @click="emit('move', only, -1)"
      >
        <span class="material-symbols-outlined" aria-hidden="true">arrow_downward</span>{{ t("drawVector.tree.down") }}
      </button>
    </div>
  </section>
</template>
