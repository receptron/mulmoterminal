<script setup lang="ts">
import { watch, useTemplateRef } from "vue";
import AnchoredMenu from "./AnchoredMenu.vue";
import { LIST_MENU_ITEM_CLASS, LIST_MENU_PANEL_CLASS } from "./anchoredMenuClasses";
import { useDirScripts, type RunnableScript } from "../composables/useDirLists";
import { scriptRunCommand, type RunCommand } from "./runCommand";
import { useI18n } from "vue-i18n";

const { t } = useI18n();

// A header dropdown that lists a directory's script.json entries and emits the one
// picked, so the parent can launch it. Scripts are fetched up front (and on cwd
// change) so the button only appears when the open project actually has scripts —
// no file, no button. A directory read before shows its last list at once, with the
// button disabled until the fresh list answers.
const props = defineProps<{ cwd: string | null }>();
const emit = defineEmits<{ (e: "run", command: RunCommand): void }>();

// The same list the launch form offers for a directory — including the resolved dir the entries
// belong to (the server may fall back from a bad path), which is where the picked command runs.
// No dir yet (e.g. a single-view reconnect before the session message arrives) reads as no
// scripts, rather than a fetch with an empty cwd that the server would resolve to the DEFAULT
// workspace — the wrong project's scripts.
const { value: scriptList, loading: scriptsLoading, load: loadScripts } = useDirScripts();

// Teleported and pulled back inside the viewport, because this row sits at the cell's right edge
// often enough that a menu hanging rightwards from it was cut off by the cell.
const menu = useTemplateRef<InstanceType<typeof AnchoredMenu>>("menu");

watch(
  () => props.cwd,
  (dir) => {
    // Close first: a cwd change invalidates the open dropdown.
    menu.value?.close();
    void loadScripts(dir);
  },
  { immediate: true },
);

function pick(s: RunnableScript) {
  emit("run", scriptRunCommand(s, scriptList.value.cwd ?? props.cwd));
  menu.value?.leave();
}
</script>

<template>
  <AnchoredMenu
    v-if="scriptList.scripts.length"
    ref="menu"
    item-selector='[role="menuitem"]'
    initial-focus="first"
    :panel-class="LIST_MENU_PANEL_CLASS"
    testid="run-menu"
  >
    <template #trigger="{ open, toggle }">
      <button
        class="inline-flex items-center gap-1 border border-border bg-base text-secondary font-sans text-[12px] leading-none py-[5px] px-2.5 rounded-md cursor-pointer hover:bg-hover hover:text-fg aria-expanded:bg-hover aria-expanded:text-fg disabled:cursor-default disabled:opacity-60"
        :aria-expanded="open"
        aria-haspopup="menu"
        :disabled="scriptsLoading"
        :data-tip="t('tips.overlays.runScript')"
        @click="toggle"
      >
        <span class="material-symbols-outlined" aria-hidden="true">play_arrow</span> Run
        <span class="material-symbols-outlined" aria-hidden="true">{{ open ? "expand_less" : "expand_more" }}</span>
      </button>
    </template>
    <button v-for="s in scriptList.scripts" :key="s.index" :class="LIST_MENU_ITEM_CLASS" role="menuitem" :data-tip="s.command" @click="pick(s)">
      <span class="material-symbols-outlined flex-none" aria-hidden="true">play_arrow</span>
      <span class="truncate">{{ s.label }}</span>
    </button>
  </AnchoredMenu>
</template>
