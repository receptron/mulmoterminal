<script setup lang="ts">
// The launcher's directories in the order it shows them, ranked by `orderPriority` and reordered
// without renumbering (#3635). The rules are in orderPriorityMoves.ts; this only shows and saves.
import { computed, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import { useDirFieldState } from "../../composables/useDirConfig";
import { orderByDirPriority } from "../../../common/dirPriorityOrder";
import { normalizeOrderPriority } from "../../../common/orderPriority";
import type { DirConfigEdit } from "../../../common/dirConfigForm";
import { presetLabel } from "../presets";
import { saveDirConfigEdit } from "../dirConfigEditApi";
import RowIconButton from "./RowIconButton.vue";
import {
  PRIORITY_BLOCK_SIZE,
  blockChoices,
  layoutByBlock,
  moveToBlock,
  moveWithinBlock,
  type MoveDirection,
  type PriorityWrite,
  type RankedDir,
} from "./orderPriorityMoves";

const props = defineProps<{ paths: string[] }>();
const { t } = useI18n();

const { values: priorities, settled } = useDirFieldState(
  computed(() => props.paths),
  (config) => config.orderPriority,
);
// What a save's own answer says is on disk now, until the shared read catches up. Without it the
// list shows the old ranks between a save and the invalidation re-read, and a click in that gap
// computes its writes from them.
const written = ref<Record<string, number | null>>({});
watch(priorities, (read) => {
  written.value = Object.fromEntries(Object.entries(written.value).filter(([path, rank]) => (read[path] ?? null) !== rank));
});

const rankOf = (path: string): number | null => (path in written.value ? (written.value[path] ?? null) : (priorities.value[path] ?? null));
const ranked = (path: string): [string, number][] => {
  const rank = rankOf(path);
  return rank === null ? [] : [[path, rank]];
};
const layout = computed(() => {
  const ranks = Object.fromEntries(props.paths.flatMap(ranked));
  return layoutByBlock(orderByDirPriority(props.paths, (path) => path, ranks).map((path): RankedDir => ({ path, priority: rankOf(path) })));
});
const choices = computed(() => blockChoices(layout.value));
// A directory not read yet looks exactly like one with no rank, so nothing moves until all are read.
const ready = computed(() => props.paths.every((path) => settled.value.has(path)));

const blockLabel = (block: number) => t("dirOrder.blockHeading", { start: block * PRIORITY_BLOCK_SIZE, end: (block + 1) * PRIORITY_BLOCK_SIZE - 1 });

const saving = ref(false);
const failed = ref(false);
const locked = computed(() => saving.value || !ready.value);

const editFor = (priority: number | null): DirConfigEdit =>
  priority === null ? { set: {}, unset: ["orderPriority"] } : { set: { orderPriority: priority }, unset: [], newKeysTo: "local" };

async function writeRank(path: string, priority: number | null): Promise<boolean> {
  const result = await saveDirConfigEdit(path, editFor(priority));
  if (result.ok) written.value = { ...written.value, [path]: normalizeOrderPriority(result.detail.formValues.orderPriority) };
  return result.ok;
}

// A write, or a restore of a rank that was unset (null).
type RankWrite = { path: string; priority: number | null };

// In order, stopping at the first refusal; answers the writes that landed.
async function applyInOrder(writes: readonly RankWrite[]): Promise<RankWrite[]> {
  const applied: RankWrite[] = [];
  for (const write of writes) {
    if (!(await writeRank(write.path, write.priority))) break;
    applied.push(write);
  }
  return applied;
}

// A swap is two files. When the second refuses, the first is put back, so a failed move never
// leaves two rows on one rank behind an error that says nothing moved.
async function save(writes: PriorityWrite[]): Promise<void> {
  if (writes.length === 0 || locked.value) return;
  const before = new Map(writes.map((write) => [write.path, rankOf(write.path)]));
  saving.value = true;
  failed.value = false;
  try {
    const applied = await applyInOrder(writes);
    if (applied.length === writes.length) return;
    failed.value = true;
    await applyInOrder(applied.map((write) => ({ path: write.path, priority: before.get(write.path) ?? null })));
  } finally {
    saving.value = false;
  }
}

const canMove = (path: string, direction: MoveDirection) => moveWithinBlock(layout.value, path, direction).length > 0;
const move = (path: string, direction: MoveDirection) => save(moveWithinBlock(layout.value, path, direction));

function onBlockPicked(path: string, event: Event): void {
  const { target } = event;
  if (!(target instanceof HTMLSelectElement) || target.value === "") return;
  const block = Number(target.value);
  // Back to what the row holds now: a move that writes nothing must not leave the pick on screen,
  // and one that does redraws the row from disk.
  target.value = target.dataset.current ?? "";
  if (Number.isInteger(block)) void save(moveToBlock(layout.value, path, block));
}

const SELECT = "rounded border border-border bg-elevated px-1 py-0.5 font-sans text-[11px] text-secondary disabled:opacity-60";
</script>

<template>
  <p class="mb-2 mt-1.5 text-[12px] text-dim">{{ t("dirOrder.intro") }}</p>
  <p v-if="paths.length === 0" class="text-[12px] text-dim">{{ t("dirOrder.empty") }}</p>
  <template v-else>
    <section v-for="group in layout.blocks" :key="group.block" class="mb-3" data-testid="dir-order-block">
      <h4 class="m-0 mb-1 font-mono text-[11px] font-normal text-muted">{{ blockLabel(group.block) }}</h4>
      <ul class="m-0 list-none p-0">
        <li
          v-for="dir in group.dirs"
          :key="dir.path"
          class="flex items-center gap-2 border-b border-border py-1 last:border-b-0"
          data-testid="dir-order-row"
          :data-dir="dir.path"
        >
          <span class="w-12 flex-none text-right font-mono text-[11px] text-fg" data-testid="dir-order-value">{{ dir.priority }}</span>
          <span class="flex-none text-[13px] font-semibold text-fg">{{ presetLabel(dir.path) }}</span>
          <span class="min-w-0 flex-auto truncate font-mono text-[11px] text-dim" :data-tip="dir.path">{{ dir.path }}</span>
          <RowIconButton
            icon="arrow_upward"
            :label="t('dirOrder.moveUp', { name: presetLabel(dir.path) })"
            :disabled="locked || !canMove(dir.path, 'up')"
            data-testid="dir-order-up"
            @click="move(dir.path, 'up')"
          />
          <RowIconButton
            icon="arrow_downward"
            :label="t('dirOrder.moveDown', { name: presetLabel(dir.path) })"
            :disabled="locked || !canMove(dir.path, 'down')"
            data-testid="dir-order-down"
            @click="move(dir.path, 'down')"
          />
          <select
            :class="SELECT"
            :aria-label="t('dirOrder.moveToBlock', { name: presetLabel(dir.path) })"
            :disabled="locked"
            :value="group.block"
            :data-current="group.block"
            data-testid="dir-order-block-select"
            @change="onBlockPicked(dir.path, $event)"
          >
            <option v-for="choice in choices" :key="choice" :value="choice">{{ blockLabel(choice) }}</option>
          </select>
        </li>
      </ul>
    </section>
    <section v-if="layout.unset.length" class="mb-3" data-testid="dir-order-unset">
      <h4 class="m-0 mb-1 text-[11px] font-normal text-muted">{{ t("dirOrder.unsetHeading") }}</h4>
      <ul class="m-0 list-none p-0">
        <li
          v-for="dir in layout.unset"
          :key="dir.path"
          class="flex items-center gap-2 border-b border-border py-1 last:border-b-0"
          data-testid="dir-order-row"
          :data-dir="dir.path"
        >
          <span class="w-12 flex-none text-right font-mono text-[11px] text-dim">—</span>
          <span class="flex-none text-[13px] font-semibold text-fg">{{ presetLabel(dir.path) }}</span>
          <span class="min-w-0 flex-auto truncate font-mono text-[11px] text-dim" :data-tip="dir.path">{{ dir.path }}</span>
          <select
            :class="SELECT"
            :aria-label="t('dirOrder.addToNamed', { name: presetLabel(dir.path) })"
            :disabled="locked"
            value=""
            data-current=""
            data-testid="dir-order-add"
            @change="onBlockPicked(dir.path, $event)"
          >
            <option value="" disabled>{{ t("dirOrder.addTo") }}</option>
            <option v-for="choice in choices" :key="choice" :value="choice">{{ blockLabel(choice) }}</option>
          </select>
        </li>
      </ul>
    </section>
    <p v-if="failed" class="m-0 text-[11px] text-err-text" role="alert">{{ t("dirOrder.failed") }}</p>
    <p class="mb-1 mt-2 text-[11px] text-dim">{{ t("dirOrder.note") }}</p>
  </template>
</template>
