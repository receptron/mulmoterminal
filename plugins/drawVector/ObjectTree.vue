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
  duplicate: [path: TreePath];
  remove: [];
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
    <h3 class="ek-heading">{{ t("drawVector.tree.title") }}</h3>
    <ul class="flex flex-col overflow-hidden rounded-lg border border-[var(--ek-border)]" :aria-label="t('drawVector.tree.title')">
      <li
        v-for="row in rows"
        :key="rowId(row.path)"
        :data-testid="`draw-row-${rowId(row.path)}`"
        class="flex items-center gap-1 border-b border-[var(--ek-border)] px-1.5 py-1 last:border-b-0"
        :class="isSelected(row.path) ? 'bg-[var(--ek-bg-selected)]' : 'hover:bg-[var(--ek-bg-hover)]'"
        :style="{ paddingLeft: `${row.depth * INDENT_REM + 0.25}rem` }"
      >
        <button
          type="button"
          :data-testid="`draw-row-visible-${rowId(row.path)}`"
          class="inline-flex rounded p-0.5 text-[var(--ek-muted)] hover:bg-[var(--ek-bg-hover)] hover:text-[var(--ek-text)]"
          :aria-pressed="row.object.visible"
          :aria-label="t('drawVector.tree.visible', { name: row.object.name })"
          @click="emit('toggle', row.path, 'visible')"
        >
          <span class="material-symbols-outlined text-base" aria-hidden="true">{{ row.object.visible ? "visibility" : "visibility_off" }}</span>
        </button>
        <button
          type="button"
          :data-testid="`draw-row-locked-${rowId(row.path)}`"
          class="inline-flex rounded p-0.5 text-[var(--ek-muted)] hover:bg-[var(--ek-bg-hover)] hover:text-[var(--ek-text)]"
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
          <span class="material-symbols-outlined text-base text-[var(--ek-muted)]" aria-hidden="true">{{ KIND_ICONS[row.object.kind] }}</span>
          <span class="truncate" :class="row.object.visible ? '' : 'text-[var(--ek-muted)]'">{{ row.object.name }}</span>
        </button>
      </li>
    </ul>
    <div v-if="selection.length > 0" class="ek-wrap">
      <template v-if="only">
        <button type="button" data-testid="draw-move-up" class="ek-btn" :disabled="place?.atTop" @click="emit('move', only, 1)">
          <span class="material-symbols-outlined" aria-hidden="true">arrow_upward</span>{{ t("drawVector.tree.up") }}
        </button>
        <button type="button" data-testid="draw-move-down" class="ek-btn" :disabled="place?.atBottom" @click="emit('move', only, -1)">
          <span class="material-symbols-outlined" aria-hidden="true">arrow_downward</span>{{ t("drawVector.tree.down") }}
        </button>
        <button type="button" data-testid="draw-duplicate" class="ek-btn" @click="emit('duplicate', only)">
          <span class="material-symbols-outlined" aria-hidden="true">content_copy</span>{{ t("drawVector.tree.duplicate") }}
        </button>
      </template>
      <button type="button" data-testid="draw-remove" class="ek-btn" @click="emit('remove')">
        <span class="material-symbols-outlined" aria-hidden="true">delete</span>{{ t("drawVector.tree.remove") }}
      </button>
    </div>
  </section>
</template>
