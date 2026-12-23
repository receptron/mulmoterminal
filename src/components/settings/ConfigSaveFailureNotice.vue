<script setup lang="ts">
import { computed, onUnmounted } from "vue";
import { useI18n } from "vue-i18n";
import { configSaveFailure, forgetConfigSaveFailure, type ConfigSaveReason } from "../../composables/configSaveFailure";

const { t } = useI18n();

function sentence(reason: ConfigSaveReason): string {
  if (reason.kind === "rejected") return t("settingsControls.configSave.rejected", { detail: reason.detail });
  if (reason.kind === "unclear") return t("settingsControls.configSave.unclear", { status: reason.status });
  if (reason.kind === "unreadable" && reason.backup) return t("settingsControls.configSave.unreadableBackup", { backup: reason.backup });
  return t(`settingsControls.configSave.${reason.kind}`);
}
const text = computed(() => (configSaveFailure.value ? sentence(configSaveFailure.value.reason) : ""));

onUnmounted(forgetConfigSaveFailure);
</script>

<template>
  <!-- Keyed by the failure, so the same reason twice in a row is announced twice. -->
  <p
    v-if="configSaveFailure"
    :key="configSaveFailure.at"
    class="m-0 shrink-0 border-t border-border px-4 py-2 text-[12px] text-err-text [overflow-wrap:anywhere]"
    role="alert"
    data-testid="settings-save-failed"
  >
    {{ text }}
  </p>
</template>
