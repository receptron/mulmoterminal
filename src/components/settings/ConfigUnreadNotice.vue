<script setup lang="ts">
import { ref } from "vue";
import { useI18n } from "vue-i18n";
import { useConfigRefresh } from "../../composables/configRefresh";
import SettingsButton from "../SettingsButton.vue";

const { t } = useI18n();
const readConfig = useConfigRefresh();
const busy = ref(false);

async function readAgain() {
  busy.value = true;
  await readConfig();
  busy.value = false;
}
</script>

<template>
  <div class="flex flex-col items-start gap-2 text-[12px] text-muted" role="status" data-testid="settings-config-unread">
    <p class="m-0">{{ t("settingsControls.configUnread.text") }}</p>
    <SettingsButton data-testid="settings-config-read-again" :disabled="busy" @click="readAgain">{{
      t("settingsControls.configUnread.button")
    }}</SettingsButton>
  </div>
</template>
