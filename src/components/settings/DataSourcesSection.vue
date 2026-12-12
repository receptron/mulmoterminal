<script setup lang="ts">
import { onMounted, ref } from "vue";
import { useI18n } from "vue-i18n";
import { DATA_SOURCES, type DataSourceCredential, type DataSourceId } from "../../../common/dataSources";
import type { DataSourceKeyOrigin, DataSourceKeyStatus } from "../../../common/dataSourceKeys";
import type { BundledSkillName } from "../../../common/bundledSkills";
import SkillLaunchButton from "../SkillLaunchButton.vue";
import SettingsButton from "../SettingsButton.vue";
import SettingsField from "../SettingsField.vue";
import { loadDataSourceKeys, removeDataSourceKey, saveDataSourceKey, type KeyAnswer } from "./dataSourceKeysApi";
import { SETTINGS_LIST } from "./sectionClasses";

const emit = defineEmits<{ (e: "launch-skill", skill: BundledSkillName): void }>();

const { t } = useI18n();

// A key typed here is sent once and never shown again: the server answers only where each key comes from.
// Null until the server has answered, so a failed load reads as unknown rather than "Not set".
const statuses = ref<Partial<Record<DataSourceId, DataSourceKeyStatus>> | null>(null);
const drafts = ref<Partial<Record<DataSourceId, string>>>({});
const busy = ref(false);
const error = ref("");

function apply(answer: KeyAnswer): boolean {
  if (!answer.ok) {
    error.value = answer.error;
    return false;
  }
  error.value = "";
  statuses.value = Object.fromEntries(answer.value.map((status) => [status.id, status]));
  return true;
}

// One request at a time, the first load included, so no answer can land on top of a newer one.
async function run(request: () => Promise<KeyAnswer>): Promise<boolean> {
  if (busy.value) return false;
  busy.value = true;
  try {
    return apply(await request());
  } finally {
    busy.value = false;
  }
}

async function save(id: DataSourceId): Promise<void> {
  const value = drafts.value[id]?.trim() ?? "";
  if (value === "") return;
  // A key typed while the save was in flight was not sent, so it stays in the field.
  if (await run(() => saveDataSourceKey(id, value))) {
    if (drafts.value[id]?.trim() === value) drafts.value = { ...drafts.value, [id]: "" };
  }
}

function remove(id: DataSourceId): void {
  if (window.confirm(t("settings.dataSources.confirmRemove", { name: t(`settings.dataSources.sources.${id}`) }))) void run(() => removeDataSourceKey(id));
}

const load = (): Promise<boolean> => run(loadDataSourceKeys);

// A contact is not a secret and is typed rather than pasted, so it is shown as it is entered.
const COPY: Record<DataSourceCredential, { link: string; label: string; placeholder: string; replace: string; field: string }> = {
  key: { link: "getKey", label: "keyLabel", placeholder: "placeholder", replace: "placeholderReplace", field: "password" },
  contact: { link: "aboutContact", label: "contactLabel", placeholder: "contactPlaceholder", replace: "contactPlaceholderReplace", field: "email" },
};

type ShownOrigin = DataSourceKeyOrigin | "unknown";
const originOf = (id: DataSourceId): ShownOrigin => (statuses.value === null ? "unknown" : (statuses.value[id]?.origin ?? "none"));
const savedHere = (id: DataSourceId): boolean => statuses.value?.[id]?.saved === true;

onMounted(load);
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
        <span
          class="text-[12px]"
          :class="originOf(source.id) === 'env' || originOf(source.id) === 'settings' ? 'text-ok' : 'text-muted'"
          data-testid="data-source-origin"
        >
          {{ t(`settings.dataSources.origin.${originOf(source.id)}`, { env: source.envVar }) }}
        </span>
        <a :href="source.signupUrl" target="_blank" rel="noopener noreferrer" class="ml-auto text-[12px] text-accent">{{
          t(`settings.dataSources.${COPY[source.credential].link}`)
        }}</a>
      </div>
      <div class="flex items-center gap-2">
        <SettingsField
          :model-value="drafts[source.id] ?? ''"
          :type="COPY[source.credential].field"
          autocomplete="off"
          spellcheck="false"
          class="flex-auto font-mono"
          :placeholder="t(`settings.dataSources.${savedHere(source.id) ? COPY[source.credential].replace : COPY[source.credential].placeholder}`)"
          :aria-label="t(`settings.dataSources.${COPY[source.credential].label}`, { name: t(`settings.dataSources.sources.${source.id}`) })"
          @update:model-value="drafts[source.id] = $event"
          @keydown.enter="save(source.id)"
        />
        <SettingsButton :disabled="busy || !drafts[source.id]?.trim()" @click="save(source.id)">{{ t("settings.dataSources.save") }}</SettingsButton>
        <SettingsButton v-if="savedHere(source.id)" :disabled="busy" @click="remove(source.id)">{{ t("settings.dataSources.remove") }}</SettingsButton>
      </div>
      <p v-if="source.credential === 'contact'" class="m-0 text-[12px] text-dim">{{ t("settings.dataSources.contactNote") }}</p>
      <p v-if="originOf(source.id) === 'env'" class="m-0 text-[12px] text-dim">{{ t("settings.dataSources.envWins", { env: source.envVar }) }}</p>
    </li>
  </ul>
  <p class="mb-3 mt-1.5 text-[12px] text-dim">{{ t("settings.dataSources.storage") }}</p>
  <p v-if="error" class="mb-3 mt-1.5 text-[12px] text-err-text" role="alert">{{ error }}</p>
  <SettingsButton v-if="statuses === null && !busy" data-testid="data-sources-retry" @click="load">{{ t("settings.dataSources.retry") }}</SettingsButton>
  <div class="mt-1.5">
    <SkillLaunchButton
      skill="mulmoterminal-data-import"
      icon="query_stats"
      :label="t('settings.dataSources.askSkill')"
      :hint="t('settings.dataSources.askSkillHint')"
      @launch="emit('launch-skill', $event)"
    />
  </div>
</template>
