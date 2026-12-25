<script setup lang="ts">
// What to do about a working directory that does not exist, asked under the launch form's field (#4354).
import { onMounted, ref } from "vue";
import { useI18n } from "vue-i18n";
import type { MissingDirChoice } from "../../common/missingDir";

const props = defineProps<{ path: string; creating: boolean; takeKeyboard: boolean }>();
const emit = defineEmits<{ (e: "choose", choice: MissingDirChoice, remember: boolean): void }>();

const { t } = useI18n();
const remember = ref(false);
const firstChoice = ref<HTMLButtonElement | null>(null);
onMounted(() => {
  if (props.takeKeyboard) firstChoice.value?.focus();
});

// The Enter that opened this can still be held down, and a button answers each repeat with a click.
const ignoreHeldKey = (event: KeyboardEvent): void => {
  if (event.repeat) event.preventDefault();
};

const BUTTON =
  "inline-flex cursor-pointer items-center gap-1 rounded-md border border-border bg-elevated px-2.5 py-1 font-sans text-[12px] text-fg enabled:hover:border-accent enabled:hover:bg-hover disabled:cursor-default disabled:opacity-40";
</script>

<template>
  <div
    data-testid="missing-dir"
    role="group"
    :aria-label="t('missingDir.question', { path })"
    class="flex flex-col items-center gap-2 rounded-md border border-border bg-deep px-3 py-2.5"
    @keydown.esc.prevent.stop="emit('choose', 'refuse', false)"
    @keydown.enter="ignoreHeldKey"
  >
    <span class="max-w-full break-all text-center font-sans text-[12px] text-fg">{{ t("missingDir.question", { path }) }}</span>
    <span class="flex flex-wrap justify-center gap-1.5">
      <button ref="firstChoice" type="button" data-testid="missing-dir-create" :class="BUTTON" :disabled="creating" @click="emit('choose', 'create', remember)">
        <span class="material-symbols-outlined text-[14px]" aria-hidden="true">create_new_folder</span>{{ t("missingDir.create") }}
      </button>
      <button type="button" data-testid="missing-dir-create-git" :class="BUTTON" :disabled="creating" @click="emit('choose', 'create-git', remember)">
        <span class="material-symbols-outlined text-[14px]" aria-hidden="true">commit</span>{{ t("missingDir.createGit") }}
      </button>
      <button type="button" data-testid="missing-dir-refuse" :class="BUTTON" :disabled="creating" @click="emit('choose', 'refuse', remember)">
        {{ t("missingDir.refuse") }}
      </button>
    </span>
    <label class="flex cursor-pointer items-center gap-1.5 font-sans text-[11px] text-dim">
      <input v-model="remember" type="checkbox" data-testid="missing-dir-remember" class="cursor-pointer" :disabled="creating" />
      {{ t("missingDir.remember") }}
    </label>
  </div>
</template>
