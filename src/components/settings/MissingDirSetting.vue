<script setup lang="ts">
import { useI18n } from "vue-i18n";
import { isMissingDirMode, MISSING_DIR_MODES } from "../../../common/missingDir";
import { missingDirMode, saveMissingDirMode } from "../../composables/missingDirMode";

const { t } = useI18n();

// A refused save puts the choice back, as saveSwitch does for the boxes.
async function onChange(e: Event) {
  const select = e.target;
  if (!(select instanceof HTMLSelectElement) || !isMissingDirMode(select.value)) return;
  if (!(await saveMissingDirMode(select.value))) select.value = missingDirMode.value;
}
</script>

<template>
  <p class="mb-1.5 mt-3 text-[12px] text-dim">
    <strong class="text-fg">{{ t("missingDir.setting.title") }}</strong> — {{ t("missingDir.setting.hint") }}
  </p>
  <select
    data-testid="settings-missing-dir"
    class="mb-1 w-full cursor-pointer rounded-lg border border-border bg-elevated px-2 py-1.5 text-[12px] text-fg"
    :value="missingDirMode"
    :aria-label="t('missingDir.setting.title')"
    @change="onChange"
  >
    <option v-for="mode in MISSING_DIR_MODES" :key="mode" :value="mode">{{ t(`missingDir.setting.modes.${mode}`) }}</option>
  </select>
</template>
