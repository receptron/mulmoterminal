<script setup lang="ts">
import { computed, onMounted, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import MarkdownProse from "../MarkdownProse.vue";
import { GUIDE_SITE_ORIGIN, guideLanguageFor } from "../../../common/whatsNew";
import type { FeatureListPage } from "../../../common/featureList";
import { fetchFeatureList } from "../../composables/featureList";

// Everything MulmoTerminal does, from the guide's feature list (#3809): the same page the docs site
// publishes, kept current at every release, so a feature nobody stumbled on can still be found.
const { t, locale } = useI18n();

const page = ref<FeatureListPage | null>(null);
const failed = ref(false);
// Korean and Chinese readers get the English page, and are told so.
const readsEnglishPage = computed(() => guideLanguageFor(locale.value) !== locale.value);

// A change of language can start a second read before the first answers; only the latest counts.
let request = 0;
async function load() {
  const mine = ++request;
  const answer = await fetchFeatureList(locale.value);
  if (mine !== request) return;
  page.value = answer;
  failed.value = answer === null;
}

onMounted(load);
watch(locale, () => void load());
</script>

<template>
  <p v-if="readsEnglishPage" class="m-0 mt-1.5 text-[11px] text-dim" data-testid="feature-list-english">{{ t("featureList.englishOnly") }}</p>
  <p v-if="failed" class="mt-1.5 text-[12px] text-err-text" role="alert" data-testid="feature-list-failed">{{ t("featureList.failed") }}</p>
  <p v-else-if="!page" class="mt-1.5 text-[12px] text-dim">{{ t("featureList.loading") }}</p>
  <article v-if="page" class="flex flex-col gap-2" data-testid="feature-list-page">
    <p v-if="page.asOf" class="m-0 mt-1.5 text-[11px] text-dim" data-testid="feature-list-as-of">{{ t("featureList.asOf", { version: page.asOf }) }}</p>
    <MarkdownProse :markdown="page.markdown" :trusted-image-origin="GUIDE_SITE_ORIGIN" class="font-sans text-[13px] leading-[1.6] text-fg" />
    <a :href="page.url" target="_blank" rel="noopener noreferrer" class="self-start text-[11px] text-dim underline hover:text-fg">{{
      t("featureList.openOnWeb")
    }}</a>
  </article>
</template>
