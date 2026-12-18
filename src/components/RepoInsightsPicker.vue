<script setup lang="ts">
// The repositories the insights view can open (#4124): the GitHub view's repos plus any already stored.
import { onMounted, ref } from "vue";
import { useI18n } from "vue-i18n";
import { isInsightsReposResponse, type InsightsReposResponse } from "../../common/repoInsights";
import { fetchWithTimeout } from "../utils/fetchWithTimeout";
import GithubLoading from "./GithubLoading.vue";
import { lastInsightsRepos, WHOLE_LIST } from "../composables/githubLastKnown";

const emit = defineEmits<{ (e: "pick", repo: string): void; (e: "list" | "close"): void }>();

const { t, locale } = useI18n();
// What the page last read shows at once; the read on mount then replaces it.
const shownRepos = lastInsightsRepos.get(WHOLE_LIST);
const repos = ref<InsightsReposResponse["repos"]>(shownRepos ?? []);
const loading = ref(shownRepos === undefined);
const failed = ref(false);

onMounted(async () => {
  const remember = lastInsightsRepos.setterFor(WHOLE_LIST);
  try {
    const res = await fetchWithTimeout("/api/github/insights/repos");
    const body: unknown = await res.json();
    failed.value = !res.ok || !isInsightsReposResponse(body);
    if (res.ok && isInsightsReposResponse(body)) {
      repos.value = body.repos;
      remember(body.repos);
    }
  } catch {
    failed.value = true;
  } finally {
    loading.value = false;
  }
});

const when = (iso: string | null): string =>
  iso === null
    ? t("repoInsights.neverSynced")
    : t("repoInsights.syncedAt", { when: new Date(iso).toLocaleString(locale.value, { dateStyle: "short", timeStyle: "short" }) });
</script>

<template>
  <div class="flex h-full min-h-0 min-w-0 flex-col bg-deep" role="region" :aria-label="t('repoInsights.region')">
    <header class="flex flex-none items-center gap-2.5 border-b border-border bg-panel px-4 py-2">
      <span class="text-[14px] font-[650] text-fg">{{ t("repoInsights.title") }}</span>
      <span class="text-[12px] text-muted">{{ t("repoInsights.pickRepo") }}</span>
      <button
        type="button"
        class="ml-auto h-6 cursor-pointer rounded-md border border-border bg-base px-2 text-[12px] text-secondary hover:bg-hover hover:text-fg"
        data-testid="insights-to-list"
        @click="emit('list')"
      >
        {{ t("repoInsights.toList") }}
      </button>
      <button
        type="button"
        class="h-6 w-[26px] cursor-pointer rounded-md border border-border bg-base text-[14px] text-secondary hover:bg-hover hover:text-fg"
        :aria-label="t('repoInsights.close')"
        :data-tip="t('repoInsights.close')"
        @click="emit('close')"
      >
        <span class="material-symbols-outlined" aria-hidden="true">close</span>
      </button>
    </header>
    <div class="min-h-0 flex-auto overflow-y-auto p-4">
      <GithubLoading v-if="loading" />
      <p v-if="failed" class="m-0 mb-3 text-[12px] text-err">{{ t("repoInsights.loadFailed") }}</p>
      <p v-if="!loading && !failed && repos.length === 0" class="m-0 text-[12px] text-muted">{{ t("repoInsights.noRepos") }}</p>
      <ul v-if="repos.length > 0" class="m-0 flex list-none flex-col gap-1.5 p-0" data-testid="insights-repos">
        <li v-for="row in repos" :key="row.repo">
          <button
            type="button"
            class="flex w-full cursor-pointer items-center gap-3 rounded-lg border border-border bg-panel px-3 py-2 text-left hover:bg-hover"
            @click="emit('pick', row.repo)"
          >
            <span class="material-symbols-outlined text-[18px] text-muted" aria-hidden="true">monitoring</span>
            <span class="text-[13px] text-fg">{{ row.repo }}</span>
            <span class="ml-auto text-[11px] text-muted">{{ when(row.syncedAt) }}</span>
          </button>
        </li>
      </ul>
    </div>
  </div>
</template>
