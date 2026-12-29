<script setup lang="ts">
// One burner per project above the roster (#4387). A click enlarges the project's session that most wants it.
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import { BURNER_LEVEL_KEY } from "./burner";
import { rosterStatusKey } from "./attentionStatus";
import RosterRailMark from "./RosterRailMark.vue";
import type { StoveProject } from "./stove";

const props = defineProps<{ projects: StoveProject[]; folded: boolean }>();
const emit = defineEmits<{ enlarge: [event: Event, uid: number]; fold: [folded: boolean] }>();
const { t } = useI18n();

const RING = "border-[#f59e0b] shadow-[0_0_0_1px_#f59e0b]";
const PLAIN = "border-border hover:bg-hover";

const waiting = computed(() => props.projects.filter((project) => project.needsYou).length);

const stateWords = (project: StoveProject): string[] => {
  const heat = project.burner ? [t(BURNER_LEVEL_KEY[project.burner.level])] : [];
  if (project.needsYou) return [t("status.stove.needsYou"), ...heat];
  return heat.length > 0 ? heat : [t(rosterStatusKey(project.status, false))];
};
// One session is what a burner without a number means.
const showsSessions = (project: StoveProject): boolean => project.sessions > 1;
const words = (project: StoveProject): string[] => [
  project.name,
  ...stateWords(project),
  ...(showsSessions(project) ? [t("status.stove.sessions", { count: project.sessions })] : []),
];
</script>

<template>
  <!-- Stays put while the rows scroll: a project that needs the user may have its rows far below. The
       negative offsets cancel the list's own padding, where the rows would show past its edges. -->
  <div
    data-testid="roster-stove"
    role="group"
    :aria-label="t('status.stove.label')"
    class="sticky -top-1.5 z-10 -mt-1.5 -ml-1.5 shrink-0 border-b border-border bg-deep shadow-md"
  >
    <button
      type="button"
      data-testid="stove-fold"
      :aria-expanded="!folded"
      class="flex h-7 w-full cursor-pointer items-center gap-1.5 border-0 bg-transparent px-2 text-[11px] text-fg hover:bg-hover"
      @click="emit('fold', !folded)"
    >
      <span class="material-symbols-outlined text-[16px]" aria-hidden="true">{{ folded ? "chevron_right" : "expand_more" }}</span>
      <span>{{ t("status.stove.label") }}</span>
      <span data-testid="stove-total" class="text-muted">{{ projects.length }}</span>
      <!-- Folding must not hide that somebody is waiting. -->
      <span v-if="waiting > 0" data-testid="stove-waiting" class="ml-auto flex min-w-0 items-center gap-1.5">
        <span class="h-2.5 w-2.5 shrink-0 rounded-full bg-[#f59e0b]" aria-hidden="true" />
        <span class="truncate">{{ t("status.stove.waiting", { count: waiting }) }}</span>
      </span>
    </button>
    <div v-if="!folded" data-testid="stove-burners" class="flex max-h-28 flex-wrap gap-1.5 overflow-y-auto px-1.5 pt-0.5 pb-1.5">
      <button
        v-for="project in projects"
        :key="project.key"
        type="button"
        data-testid="stove-burner"
        :data-needs-you="project.needsYou"
        class="flex h-7 max-w-full min-w-0 cursor-pointer items-center gap-1.5 rounded-md border bg-panel px-1.5 text-[11px] text-fg"
        :class="project.needsYou ? RING : PLAIN"
        :data-tip="words(project).join('\n')"
        :aria-label="words(project).join(', ')"
        @click="emit('enlarge', $event, project.uid)"
      >
        <RosterRailMark :status="project.status" :burner="project.burner" :still="project.still" />
        <span class="truncate">{{ project.label }}</span>
        <span v-if="showsSessions(project)" data-testid="stove-sessions" class="shrink-0 text-muted">{{ project.sessions }}</span>
      </button>
    </div>
  </div>
</template>
