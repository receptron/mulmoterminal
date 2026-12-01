<script setup lang="ts">
// Settings → Installed plugins (#3642, PR3): the workspace ledger MulmoClaude shares, what each entry
// offers, and the two-step install — check shows what would be installed, Install takes exactly those
// bytes. The running server reads the ledger again after a change, and this list follows when told so.
import { onMounted, onUnmounted, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import SettingsButton from "../SettingsButton.vue";
import SkillLaunchButton from "../SkillLaunchButton.vue";
import SettingsField from "../SettingsField.vue";
import SettingsListRow from "./SettingsListRow.vue";
import { SETTINGS_LIST } from "./sectionClasses";
import { checkPlugin, installPlugin, listInstalledPlugins, removePlugin } from "./installedPluginsApi";
import { INSTALLED_PLUGINS_CHANGED_CHANNEL, type InstalledPluginRow, type InstallPlanView } from "../../../common/installedPlugins";
import { usePubSub } from "../../composables/usePubSub";
import type { BundledSkillName } from "../../../common/bundledSkills";

const emit = defineEmits<{ (e: "launch-skill", skill: BundledSkillName): void }>();

const { t } = useI18n();

const plugins = ref<InstalledPluginRow[]>([]);
const ledgerPath = ref("");
const source = ref("");
const plan = ref<InstallPlanView | null>(null);
// What was typed when Check ran. Install sends this back, not the plan's `source`: that is the
// ledger's label (`npm:name@1.2.3`), which is not something core parses as an install source.
const checkedInput = ref("");
const busy = ref(false);
const error = ref<string | null>(null);
const changed = ref(false);
// Set once a list has been read: an unreadable ledger is an error, not an empty one.
const loaded = ref(false);
// Set when Install was refused because the plan changed: the plan shown is then the server's current
// one, which nobody has checked, so Install waits for another Check.
const stale = ref(false);

// A plan belongs to what was typed when Check ran: editing the field after that withdraws it, so the
// field and the Install button can never name two different packages.
watch(source, (typed) => {
  if (plan.value && typed.trim() !== checkedInput.value) plan.value = null;
});

// Counts list reads, so only the newest one is applied: the read on opening can answer after the
// read that follows an install, and must not put the older list back.
const listReads = ref(0);

/** Reads the list again; answers why it could not, for the caller's alert line. */
async function refresh(): Promise<string | null> {
  const read = ++listReads.value;
  const listed = await listInstalledPlugins();
  if (read !== listReads.value) return null;
  if (!listed.ok) return listed.error;
  plugins.value = listed.value.plugins;
  ledgerPath.value = listed.value.ledgerPath;
  loaded.value = true;
  return null;
}

/** Runs one server change with the controls held, keeping its error for the alert line. */
async function run(work: () => Promise<string | null>): Promise<void> {
  if (busy.value) return;
  busy.value = true;
  error.value = null;
  error.value = await work();
  busy.value = false;
}

const check = () =>
  run(async () => {
    plan.value = null;
    stale.value = false;
    const input = source.value.trim();
    const answer = await checkPlugin(input);
    if (!answer.ok) return answer.error;
    checkedInput.value = input;
    plan.value = answer.value;
    return null;
  });

// A 409 carries the plan as it is now, so the page shows what changed instead of leaving the old one.
const install = (checked: InstallPlanView) =>
  run(async () => {
    const answer = await installPlugin(checkedInput.value, checked);
    plan.value = answer.ok ? null : (answer.plan ?? null);
    if (!answer.ok) {
      stale.value = plan.value !== null;
      return answer.error;
    }
    source.value = "";
    changed.value = true;
    return refresh();
  });

const remove = (row: InstalledPluginRow) =>
  run(async () => {
    if (!window.confirm(t("settingsControls.installedPlugins.confirmRemove", { name: row.name }))) return null;
    const answer = await removePlugin(row.name);
    if (!answer.ok) return answer.error;
    changed.value = true;
    return refresh();
  });

// The error a list read left on the alert line, so a later successful read can clear just that one
// and never an error from Check, Install or Remove.
const listError = ref<string | null>(null);

async function refreshInBackground(): Promise<void> {
  const failure = await refresh();
  if (failure !== null) {
    if (error.value === null || error.value === listError.value) error.value = failure;
    listError.value = failure;
    return;
  }
  if (listError.value !== null && error.value === listError.value) error.value = null;
  listError.value = null;
}

onMounted(async () => {
  const failure = await refresh();
  error.value = failure;
  listError.value = failure;
});

// The server reads the ledger again on its own after a change (#3714), a moment after an install from
// here, the CLI or MulmoClaude; read the list again then, so a row does not stay "not loaded".
// A change made while the socket was down sends no event, so a reconnect reads the list again too.
const { subscribe, onReconnect } = usePubSub();
const stopListening = subscribe(INSTALLED_PLUGINS_CHANGED_CHANNEL, () => {
  void refreshInBackground();
});
const stopReconnect = onReconnect(() => {
  void refreshInBackground();
});
onUnmounted(() => {
  stopListening();
  stopReconnect();
});
</script>

<template>
  <p class="mb-3 text-[12px] text-dim">{{ t("settingsControls.installedPlugins.intro") }}</p>
  <div class="mb-3">
    <SkillLaunchButton
      skill="mulmoterminal-plugin-create"
      icon="construction"
      :label="t('settingsControls.installedPlugins.makePlugin')"
      :hint="t('settingsControls.installedPlugins.makePluginHint')"
      @launch="emit('launch-skill', $event)"
    />
  </div>

  <ul v-if="plugins.length" :class="SETTINGS_LIST" data-testid="installed-plugins-list">
    <SettingsListRow v-for="row in plugins" :key="row.name" :name="row.name" :disabled="busy" @remove="remove(row)">
      <span class="flex-auto text-[12px] text-secondary">
        <span class="font-mono">{{ row.name }}@{{ row.version }}</span>
        <span class="text-muted"> · {{ row.source ?? t("settingsControls.installedPlugins.noSource") }}</span>
        <span v-if="row.toolName" class="block text-muted">{{ t("settingsControls.installedPlugins.offers", { tool: row.toolName }) }}</span>
        <span v-else class="block text-warn">{{ t("settingsControls.installedPlugins.notLoaded") }}</span>
      </span>
    </SettingsListRow>
  </ul>
  <p v-else-if="loaded" class="mb-2 text-[12px] text-muted" data-testid="installed-plugins-empty">{{ t("settingsControls.installedPlugins.none") }}</p>
  <p v-if="ledgerPath" class="mb-3 break-all font-mono text-[11px] text-muted">{{ ledgerPath }}</p>

  <p class="mb-1.5 mt-4 text-[12px] text-dim">
    <strong class="text-fg">{{ t("settingsControls.installedPlugins.add") }}</strong> — {{ t("settingsControls.installedPlugins.addHint") }}
  </p>
  <div class="mb-3 flex items-center gap-2">
    <SettingsField
      v-model="source"
      class="flex-auto font-mono"
      data-testid="installed-plugins-source"
      placeholder="@scope/name  ·  github:owner/repo#v1.0.0"
      :aria-label="t('settingsControls.installedPlugins.add')"
      spellcheck="false"
      @keydown.enter="!busy && source.trim() && check()"
    />
    <SettingsButton data-testid="installed-plugins-check" :disabled="busy || !source.trim()" @click="check">
      <span class="material-symbols-outlined" aria-hidden="true">search</span> {{ t("settingsControls.installedPlugins.check") }}
    </SettingsButton>
  </div>

  <div v-if="plan" class="mb-3 rounded-md border border-border bg-elevated p-3" data-testid="installed-plugins-plan">
    <p class="mb-1 text-[12px] text-fg">
      <span class="font-mono">{{ plan.name }}@{{ plan.version }}</span>
      <span class="text-muted"> · {{ plan.source }}</span>
    </p>
    <p v-if="plan.replaces" class="mb-1 text-[12px] text-dim">
      {{ t("settingsControls.installedPlugins.replaces", { version: plan.replaces.version }) }}
    </p>
    <p class="mb-2 text-[12px] text-dim">{{ t("settingsControls.installedPlugins.notRunNow") }}</p>
    <div class="flex items-center gap-2">
      <SettingsButton data-testid="installed-plugins-install" :disabled="busy || stale" @click="install(plan)">
        <span class="material-symbols-outlined" aria-hidden="true">download</span> {{ t("settingsControls.installedPlugins.install") }}
      </SettingsButton>
      <SettingsButton data-testid="installed-plugins-cancel" :disabled="busy" @click="plan = null">{{
        t("settingsControls.installedPlugins.cancel")
      }}</SettingsButton>
    </div>
  </div>

  <p v-if="busy" class="mb-2 text-[12px] text-muted" data-testid="installed-plugins-busy">{{ t("settingsControls.installedPlugins.working") }}</p>
  <p v-if="changed" class="mb-2 text-[12px] font-semibold text-warn" data-testid="installed-plugins-restart">
    {{ t("settingsControls.installedPlugins.restart") }}
  </p>
  <p v-if="error" class="mb-3 mt-1.5 text-[12px] text-err-text" role="alert" data-testid="installed-plugins-error">{{ error }}</p>
</template>
