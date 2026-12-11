<script setup lang="ts">
import { onMounted, ref } from "vue";
import { useI18n } from "vue-i18n";
import { DATA_SOURCES, type DataSourceId } from "../../../common/dataSources";
import type { DataSourceKeyOrigin } from "../../../common/dataSourceKeys";
import SettingsButton from "../SettingsButton.vue";
import SettingsField from "../SettingsField.vue";
import { loadDataSourceKeys, removeDataSourceKey, saveDataSourceKey, type KeyAnswer } from "./dataSourceKeysApi";
import { SETTINGS_LIST } from "./sectionClasses";

const { t } = useI18n();

// A key typed here is sent once and never shown again: the server answers only where each key comes from.
const origins = ref<Partial<Record<DataSourceId, DataSourceKeyOrigin>>>({});
const drafts = ref<Partial<Record<DataSourceId, string>>>({});
const busy = ref(false);
const error = ref("");

function apply(answer: KeyAnswer): boolean {
  if (!answer.ok) {
    error.value = answer.error;
    return false;
  }
  error.value = "";
  origins.value = Object.fromEntries(answer.value.map((status) => [status.id, status.origin]));
  return true;
}

async function run(id: DataSourceId, request: () => Promise<KeyAnswer>): Promise<void> {
  busy.value = true;
  try {
    if (apply(await request())) drafts.value = { ...drafts.value, [id]: "" };
  } finally {
    busy.value = false;
  }
}

function save(id: DataSourceId): void {
  const value = drafts.value[id]?.trim() ?? "";
  if (value !== "") void run(id, () => saveDataSourceKey(id, value));
}

function remove(id: DataSourceId): void {
  if (window.confirm(t("settings.dataSources.confirmRemove", { name: t(`settings.dataSources.sources.${id}`) }))) void run(id, () => removeDataSourceKey(id));
}

const originOf = (id: DataSourceId): DataSourceKeyOrigin => origins.value[id] ?? "none";

onMounted(async () => {
  apply(await loadDataSourceKeys());
});
</script>

<template>
  <p class="mb-3 mt-1.5 text-[12px] text-dim">{{ t("settings.dataSources.intro") }}</p>
  <ul :class="SETTINGS_LIST">
    <li
      v-for="source in DATA_SOURCES"
      :key="source.id"
      class="flex flex-col gap-1.5 rounded-md border border-border px-2.5 py-2"
      :data-testid="`data-source-${source.id}`"
    >
      <div class="flex items-center gap-2.5">
        <span class="text-[13px] font-semibold text-fg">{{ t(`settings.dataSources.sources.${source.id}`) }}</span>
        <span class="text-[12px]" :class="originOf(source.id) === 'none' ? 'text-muted' : 'text-ok'" data-testid="data-source-origin">
          {{ t(`settings.dataSources.origin.${originOf(source.id)}`, { env: source.envVar }) }}
        </span>
        <a :href="source.signupUrl" target="_blank" rel="noopener noreferrer" class="ml-auto text-[12px] text-accent">{{ t("settings.dataSources.getKey") }}</a>
      </div>
      <div class="flex items-center gap-2">
        <SettingsField
          :model-value="drafts[source.id] ?? ''"
          type="password"
          autocomplete="off"
          spellcheck="false"
          class="flex-auto font-mono"
          :placeholder="t(originOf(source.id) === 'none' ? 'settings.dataSources.placeholder' : 'settings.dataSources.placeholderReplace')"
          :aria-label="t('settings.dataSources.keyLabel', { name: t(`settings.dataSources.sources.${source.id}`) })"
          @update:model-value="drafts[source.id] = $event"
          @keydown.enter="save(source.id)"
        />
        <SettingsButton :disabled="busy || !drafts[source.id]?.trim()" @click="save(source.id)">{{ t("settings.dataSources.save") }}</SettingsButton>
        <SettingsButton v-if="originOf(source.id) === 'settings'" :disabled="busy" @click="remove(source.id)">{{
          t("settings.dataSources.remove")
        }}</SettingsButton>
      </div>
      <p v-if="originOf(source.id) === 'env'" class="m-0 text-[12px] text-dim">{{ t("settings.dataSources.envWins", { env: source.envVar }) }}</p>
    </li>
  </ul>
  <p class="mb-3 mt-1.5 text-[12px] text-dim">{{ t("settings.dataSources.storage") }}</p>
  <p v-if="error" class="mb-3 mt-1.5 text-[12px] text-err-text" role="alert">{{ error }}</p>
</template>
