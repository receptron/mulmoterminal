<script setup lang="ts">
// The full-screen frame for the development insights (#4124), driven by /github/insights[/:owner/:repo].
// The dashboard is loaded on demand: it carries ECharts, which nothing else on the start screen needs.
import { defineAsyncComponent } from "vue";
import { repoInsightsGotoRepo, useRepoInsightsView } from "../composables/useRepoInsightsView";
import { githubGotoIndex } from "../composables/useGithubView";
import { useEscapeToClose } from "../composables/useEscapeToClose";
import RepoInsightsPicker from "./RepoInsightsPicker.vue";

const RepoInsights = defineAsyncComponent(() => import("./RepoInsights.vue"));

const { isOpen, repo, close, back } = useRepoInsightsView();

useEscapeToClose(isOpen, close);
</script>

<template>
  <div v-if="isOpen" class="fixed inset-x-0 top-(--screen-top) bottom-0 z-50 flex flex-col bg-deep" data-testid="insights-overlay">
    <RepoInsights v-if="repo" :key="repo" class="min-h-0 flex-auto" :repo="repo" @back="back" @list="githubGotoIndex" @close="close" />
    <RepoInsightsPicker v-else class="min-h-0 flex-auto" @pick="repoInsightsGotoRepo" @list="githubGotoIndex" @close="close" />
  </div>
</template>
