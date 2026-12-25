<script setup lang="ts">
// What needs the user first, then one line per project (#4225).
import { computed, nextTick, useTemplateRef, watch } from "vue";
import { useI18n } from "vue-i18n";
import AskedCard from "./AskedCard.vue";
import HeldIssueCard from "./HeldIssueCard.vue";
import OverviewIssues from "./OverviewIssues.vue";
import RequestBox from "./RequestBox.vue";
import OverviewWaitingCard from "./OverviewWaitingCard.vue";
import { withDistinctTitles } from "./waitingTitles";
import { whileOverlayVisible } from "../../composables/overlayVisibility";
import { issuesForUser, issuesUnread, overview, overviewFailed, refreshOverview, waitingCount } from "../../composables/overviewStore";
import { askedAs } from "../../composables/issueDecisions";
import { useSettledClicks } from "../../composables/useSettledClicks";
import type { OverviewProject } from "../../../common/overview";

const { t } = useI18n();

const waiting = computed(() => withDistinctTitles(overview.value?.waiting ?? []));
const listHeading = computed(() => {
  if (waitingCount.value > 0) return t("overview.waitingTitle", { count: waitingCount.value });
  return t(issuesUnread.value ? "overview.issues.onlyQuestionsRead" : "overview.nothingWaiting");
});
const projects = computed(() => overview.value?.projects ?? []);

function projectText(project: OverviewProject): string {
  const parts = [
    ...(project.waiting > 0 ? [t("overview.projectWaiting", { count: project.waiting })] : []),
    ...(project.working > 0 ? [t("overview.projectWorking", { count: project.working })] : []),
  ];
  return parts.length > 0 ? parts.join(t("overview.separator")) : t("overview.projectIdle");
}

// What goes from the page, or from one list to the other, takes the focus with it, which would send the keyboard back to the top.
const page = useTemplateRef("page");
const list = useTemplateRef("list");
const listTitle = useTemplateRef("listTitle");
watch(
  overview,
  async () => {
    if (!page.value?.contains(document.activeElement)) return;
    await nextTick();
    if (document.activeElement === document.body) listTitle.value?.focus();
  },
  { flush: "pre" },
);

// The card below one that goes takes its place, and what a card says moves its own buttons.
const settled = useSettledClicks(list, () => overviewFailed.value);

whileOverlayVisible(() => void refreshOverview());
</script>

<template>
  <div class="min-h-0 flex-1 overflow-y-auto font-sans" data-testid="overview-pane">
    <div ref="page" class="mx-auto flex max-w-[760px] flex-col gap-8 px-5 py-6">
      <p v-if="overviewFailed" class="m-0 text-[13px] text-err-text" role="alert" data-testid="overview-failed">{{ t("overview.loadFailed") }}</p>
      <p v-if="!overview && !overviewFailed" class="m-0 text-[13px] text-dim">{{ t("overview.loading") }}</p>
      <template v-if="overview">
        <section
          ref="list"
          class="flex flex-col gap-3"
          @pointerdown.capture="settled.onPointerdown"
          @pointerup.capture="settled.onPointerup"
          @click.capture="settled.onClick"
        >
          <h2 ref="listTitle" tabindex="-1" class="m-0 text-[16px] font-[650] text-fg">
            {{ listHeading }}
          </h2>
          <template v-for="item in waiting" :key="item.asked?.id ?? `${item.session}-${item.question?.toolUseId ?? ''}`">
            <AskedCard v-if="item.asked" :item="item" :asked="item.asked" />
            <OverviewWaitingCard v-else :item="item" />
          </template>
          <HeldIssueCard v-for="item in issuesForUser" :key="askedAs(item)" :item="item" />
        </section>
        <RequestBox />
        <OverviewIssues :issues="overview.issues ?? []" :is-unread="issuesUnread" />
        <section class="flex flex-col gap-1">
          <h2 class="m-0 mb-1 text-[16px] font-[650] text-fg">{{ t("overview.projectsTitle") }}</h2>
          <p v-if="projects.length === 0" class="m-0 text-[13px] text-dim">{{ t("overview.noProjects") }}</p>
          <ul v-else class="m-0 list-none p-0">
            <li
              v-for="project in projects"
              :key="project.key"
              data-testid="overview-project"
              class="flex flex-wrap items-baseline gap-x-4 gap-y-0.5 border-t border-border py-2 text-[14px]"
            >
              <span class="min-w-0 flex-1 truncate font-medium text-fg">{{ project.name }}</span>
              <span :class="project.waiting > 0 ? 'text-amber' : 'text-secondary'">{{ projectText(project) }}</span>
            </li>
          </ul>
        </section>
      </template>
    </div>
  </div>
</template>
