<script setup lang="ts">
// One burner per project above the roster (#4387). A click enlarges the project's session that most wants it.
import { useI18n } from "vue-i18n";
import { BURNER_LEVEL_KEY } from "./burner";
import { rosterStatusKey } from "./attentionStatus";
import RosterRailMark from "./RosterRailMark.vue";
import type { StoveProject } from "./stove";

defineProps<{ projects: StoveProject[] }>();
const emit = defineEmits<{ enlarge: [event: Event, uid: number] }>();
const { t } = useI18n();

const RING = "border-[#f59e0b] shadow-[0_0_0_1px_#f59e0b]";
const PLAIN = "border-border hover:bg-hover";

const words = (project: StoveProject): string[] => {
  const heat = project.burner ? [t(BURNER_LEVEL_KEY[project.burner.level])] : [];
  if (project.needsYou) return [t("status.stove.needsYou"), ...heat];
  return heat.length > 0 ? heat : [t(rosterStatusKey(project.status, false))];
};
</script>

<template>
  <!-- Stays put while the rows scroll: a project that needs the user may have its rows far below. -->
  <div
    data-testid="roster-stove"
    role="group"
    :aria-label="t('status.stove.label')"
    class="sticky top-0 z-10 mr-1.5 flex max-h-28 shrink-0 flex-wrap gap-1.5 overflow-y-auto rounded-lg border border-border bg-panel p-1.5"
  >
    <button
      v-for="project in projects"
      :key="project.key"
      type="button"
      data-testid="stove-burner"
      :data-needs-you="project.needsYou"
      class="flex h-7 max-w-full min-w-0 cursor-pointer items-center gap-1.5 rounded-md border bg-deep px-1.5 text-[11px] text-fg"
      :class="project.needsYou ? RING : PLAIN"
      :data-tip="[project.name, ...words(project)].join('\n')"
      :aria-label="[project.name, ...words(project)].join(', ')"
      @click="emit('enlarge', $event, project.uid)"
    >
      <RosterRailMark :status="project.status" :burner="project.burner" :still="project.still" />
      <span class="truncate">{{ project.label }}</span>
    </button>
  </div>
</template>
