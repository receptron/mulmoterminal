<script setup lang="ts">
// What every card of the Overview has around its question: whose it is, and the way to its terminal.
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import type { OverviewWaiting } from "../../../common/overview";
import { gridSessionJump, openSessionInGrid } from "../../composables/gridSessionJump";

const props = defineProps<{ item: OverviewWaiting }>();
const { t } = useI18n();

const inGrid = computed(() => gridSessionJump.value?.has(props.item.session) ?? false);
const destination = computed(() => [props.item.project, props.item.title].filter(Boolean).join(t("overview.separator")));
</script>

<template>
  <article class="flex flex-col gap-2 rounded-lg border border-border bg-panel p-4" data-testid="overview-waiting" :aria-label="destination">
    <header class="flex flex-col gap-0.5">
      <span class="text-[12px] text-secondary">{{ item.project }}</span>
      <span v-if="item.title" class="line-clamp-2 text-[13px] text-dim">{{ item.title }}</span>
    </header>
    <slot />
    <div class="flex flex-wrap gap-2">
      <button
        type="button"
        data-testid="overview-open-terminal"
        :aria-label="`${t('overview.openTerminal')}${t('overview.separator')}${destination}`"
        class="cursor-pointer rounded-md border border-border bg-base px-3 py-1.5 text-[13px] text-secondary hover:bg-hover hover:text-fg"
        @click="openSessionInGrid(item.session)"
      >
        {{ t("overview.openTerminal") }}
      </button>
      <slot name="actions" />
    </div>
    <p v-if="!inGrid" class="m-0 text-[12px] text-dim">{{ t("overview.notInGrid") }}</p>
  </article>
</template>
