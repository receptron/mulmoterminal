<script setup lang="ts">
import { useI18n } from "vue-i18n";
import { copyOnSelect, saveCopyOnSelect } from "../../composables/copyOnSelect";
import { conversationPaneCoversTerminal, saveConversationPaneCoversTerminal } from "../../composables/conversationPaneCover";
import { fileLinkOpensPane, saveFileLinkOpensPane } from "../../composables/fileLinkOpensPane";
import { questionPaneEnabled, saveQuestionPaneEnabled } from "../../composables/questionPane";
import { terminalSubmitMode, saveTerminalSubmitMode } from "../../composables/terminalSubmitMode";
import { TERMINAL_SUBMIT_MODES, isTerminalSubmitMode } from "../../../common/terminalSubmit";
import { tmuxPrefix, saveTmuxPrefix } from "../../composables/tmuxPrefix";
import { TMUX_PREFIX_LABEL_KEYS, isTmuxPrefix, tmuxPrefixChoicesFor } from "../../../common/tmuxPrefix";
import { saveSwitch } from "./saveSwitch";

// The key-behaviour settings that are a single value each, so they get a control here rather
// than the skill the keymap needs. The keymap itself stays read-only in KeyboardShortcutsSection:
// a binding takes its key away from the program inside the terminal, which is a question about the
// user's agent, not a toggle.
const { t } = useI18n();

const onCopyOnSelectToggle = (e: Event) => saveSwitch(e, saveCopyOnSelect, copyOnSelect);

const onFileLinkOpensPaneToggle = (e: Event) => saveSwitch(e, saveFileLinkOpensPane, fileLinkOpensPane);

const onConversationPaneCoversToggle = (e: Event) => saveSwitch(e, saveConversationPaneCoversTerminal, conversationPaneCoversTerminal);

const onQuestionPaneToggle = (e: Event) => saveSwitch(e, saveQuestionPaneEnabled, questionPaneEnabled);

// A refused save puts the choice back, as saveSwitch does for the boxes.
async function onSubmitModeChange(e: Event) {
  const select = e.target;
  if (!(select instanceof HTMLSelectElement) || !isTerminalSubmitMode(select.value)) return;
  if (!(await saveTerminalSubmitMode(select.value))) select.value = terminalSubmitMode.value;
}

async function onTmuxPrefixChange(e: Event) {
  const select = e.target;
  if (!(select instanceof HTMLSelectElement) || !isTmuxPrefix(select.value)) return;
  if (!(await saveTmuxPrefix(select.value))) select.value = tmuxPrefix.value;
}
</script>

<template>
  <label class="mt-1.5 flex cursor-pointer items-start gap-2">
    <input
      type="checkbox"
      class="mt-1 cursor-pointer"
      :checked="copyOnSelect"
      :aria-label="t('settings.terminalKeys.copyOnSelect')"
      @change="onCopyOnSelectToggle"
    />
    <span class="text-[12px]">
      <strong>{{ t("settings.terminalKeys.copyOnSelectTitle") }}</strong> — {{ t("settings.terminalKeys.copyOnSelectHint") }}
    </span>
  </label>

  <!-- Beside copy-on-select: both decide what a mouse gesture in the terminal does (#3238). -->
  <label class="mt-1.5 flex cursor-pointer items-start gap-2">
    <input
      type="checkbox"
      class="mt-1 cursor-pointer"
      :checked="fileLinkOpensPane"
      :aria-label="t('settingsControls.fileLinkOpensPane.field')"
      @change="onFileLinkOpensPaneToggle"
    />
    <span class="text-[12px]">
      <strong>{{ t("settingsControls.fileLinkOpensPane.title") }}</strong> — {{ t("settingsControls.fileLinkOpensPane.hint") }}
    </span>
  </label>

  <label class="mt-1.5 flex cursor-pointer items-start gap-2">
    <input
      type="checkbox"
      class="mt-1 cursor-pointer"
      :checked="conversationPaneCoversTerminal"
      :aria-label="t('settingsControls.conversationPaneCoversTerminal.title')"
      @change="onConversationPaneCoversToggle"
    />
    <span class="text-[12px]">
      <strong>{{ t("settingsControls.conversationPaneCoversTerminal.title") }}</strong> — {{ t("settingsControls.conversationPaneCoversTerminal.hint") }}
    </span>
  </label>

  <!-- Here rather than under a pane heading: what the switch turns on is keys being typed into
       the terminal on the user's behalf, which is what this section is about. -->
  <label class="mt-1.5 flex cursor-pointer items-start gap-2">
    <input
      type="checkbox"
      class="mt-1 cursor-pointer"
      :checked="questionPaneEnabled"
      :aria-label="t('settings.terminalKeys.questionPane')"
      @change="onQuestionPaneToggle"
    />
    <span class="text-[12px]">
      <strong>{{ t("settings.terminalKeys.questionPaneTitle") }}</strong> — {{ t("settings.terminalKeys.questionPaneHint") }}
    </span>
  </label>

  <p class="mb-1.5 mt-3 text-[12px] text-dim">
    <strong class="text-fg">{{ t("settings.terminalKeys.enterTitle") }}</strong> — {{ t("settings.terminalKeys.enterHint") }}
  </p>
  <select
    class="mb-1 w-full cursor-pointer rounded-lg border border-border bg-elevated px-2 py-1.5 text-[12px] text-fg"
    :value="terminalSubmitMode"
    :aria-label="t('settings.terminalKeys.enterField')"
    @change="onSubmitModeChange"
  >
    <option v-for="mode in TERMINAL_SUBMIT_MODES" :key="mode" :value="mode">{{ t(`settings.terminalKeys.modes.${mode}`) }}</option>
  </select>

  <p class="mb-1.5 mt-3 text-[12px] text-dim">
    <strong class="text-fg">{{ t("settingsControls.tmuxPrefix.title") }}</strong> — {{ t("settingsControls.tmuxPrefix.hint") }}
  </p>
  <select
    class="mb-1 w-full cursor-pointer rounded-lg border border-border bg-elevated px-2 py-1.5 text-[12px] text-fg"
    :value="tmuxPrefix"
    :aria-label="t('settingsControls.tmuxPrefix.field')"
    @change="onTmuxPrefixChange"
  >
    <option v-for="choice in tmuxPrefixChoicesFor(tmuxPrefix)" :key="choice" :value="choice">
      {{ TMUX_PREFIX_LABEL_KEYS[choice] ? t(`settingsControls.tmuxPrefix.options.${TMUX_PREFIX_LABEL_KEYS[choice]}`) : choice }}
    </option>
  </select>
</template>
