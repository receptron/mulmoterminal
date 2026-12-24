<script setup lang="ts">
import { computed, ref } from "vue";
import { useI18n } from "vue-i18n";
import { useConfigRefresh } from "../../composables/configRefresh";
import SettingsButton from "../SettingsButton.vue";

const { t } = useI18n();
const readConfig = useConfigRefresh();
const busy = ref(false);
const failed = ref(false);

async function readAgain() {
  if (busy.value) return;
  busy.value = true;
  await readConfig();
  // Seen only when nothing was adopted: this notice is gone otherwise.
  failed.value = true;
  busy.value = false;
}

const progress = computed(() => {
  if (busy.value) return t("settingsControls.configUnread.reading");
  return failed.value ? t("settingsControls.configUnread.failed") : "";
});
</script>

<template>
  <div class="flex flex-col items-start gap-2 text-[12px] text-muted" data-testid="settings-config-unread">
    <p class="m-0">{{ t("settingsControls.configUnread.text") }}</p>
    <!-- Not `disabled` while busy, which would take the focus off it. -->
    <SettingsButton data-testid="settings-config-read-again" :aria-disabled="busy" @click="readAgain">
      {{ t("settingsControls.configUnread.button") }}
    </SettingsButton>
    <p class="m-0" role="status" data-testid="settings-config-read-progress">{{ progress }}</p>
  </div>
</template>
