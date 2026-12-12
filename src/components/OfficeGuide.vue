<script setup lang="ts">
// Examples to start from, in a place of the office: pieces of work, each a request that is put in
// the chat's message box for the reader to change and send.
//
// Three sizes, by who is reading. A place with nothing in it shows them as cards with a line each:
// the screen has nothing else to offer. A place with things in it shows one row of names, and that
// row can be put away, which leaves a single small button to bring it back.
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import { OFFICE_GUIDE_STARTERS, officeGuideHidden, setOfficeGuideHidden, type OfficeGuidePlace } from "./officeGuide";

const props = defineProps<{
  place: OfficeGuidePlace;
  /** The place has nothing in it yet. */
  empty: boolean;
  disabled?: boolean;
}>();
const emit = defineEmits<{ start: [request: string] }>();
const { t, te } = useI18n();

const key = (id: string, part: string): string => `officeGuide.${props.place}.${id}.${part}`;
const starters = computed(() =>
  OFFICE_GUIDE_STARTERS[props.place].map((starter) => ({ ...starter, title: t(key(starter.id, "title")), tip: t(key(starter.id, "tip")) })),
);
const leadKey = computed(() => `officeGuide.${props.place}.lead`);
const hidden = computed(() => !props.empty && officeGuideHidden(props.place));
const start = (id: string): void => emit("start", t(key(id, "ask")));
</script>

<template>
  <div v-if="empty" data-testid="office-guide" data-size="cards" class="flex flex-col gap-2 font-sans text-fg">
    <h2 class="m-0 text-[15px] font-semibold">{{ t(`officeGuide.${place}.heading`) }}</h2>
    <p v-if="te(leadKey)" class="m-0 text-[13px] text-dim">{{ t(leadKey) }}</p>
    <div class="grid grid-cols-[repeat(auto-fill,minmax(200px,1fr))] gap-2">
      <button
        v-for="starter in starters"
        :key="starter.id"
        type="button"
        :data-testid="`office-guide-start-${starter.id}`"
        class="flex cursor-pointer items-center gap-3 rounded border border-border bg-panel px-3 py-2.5 text-left text-fg hover:bg-hover disabled:cursor-default"
        :disabled="disabled"
        @click="start(starter.id)"
      >
        <span class="material-symbols-outlined flex-none text-[28px] leading-none text-dim" aria-hidden="true">{{ starter.icon }}</span>
        <span class="flex min-w-0 flex-col gap-0.5">
          <span class="text-[14px] font-medium">{{ starter.title }}</span>
          <span class="text-[12px] text-dim">{{ starter.tip }}</span>
        </span>
      </button>
    </div>
    <p class="m-0 text-[12px] text-dim">{{ t("officeGuide.note") }}</p>
  </div>
  <button
    v-else-if="hidden"
    type="button"
    data-testid="office-guide-show"
    class="flex cursor-pointer items-center gap-1 self-start border-0 bg-transparent p-0 font-sans text-[12px] text-dim hover:text-fg"
    @click="setOfficeGuideHidden(place, false)"
  >
    <span class="material-symbols-outlined text-[15px] leading-none" aria-hidden="true">lightbulb</span>
    <span>{{ t("officeGuide.show") }}</span>
  </button>
  <div v-else data-testid="office-guide" data-size="row" class="flex items-center gap-2 font-sans text-[12px] text-dim">
    <span class="flex-none">{{ t("officeGuide.label") }}</span>
    <div class="flex min-w-0 flex-auto flex-wrap items-center gap-1.5">
      <button
        v-for="starter in starters"
        :key="starter.id"
        type="button"
        :data-testid="`office-guide-start-${starter.id}`"
        class="flex cursor-pointer items-center gap-1 rounded-full border border-border bg-transparent px-2.5 py-0.5 text-[12px] text-fg hover:bg-hover disabled:cursor-default"
        :data-tip="`${starter.tip} — ${t('officeGuide.note')}`"
        :disabled="disabled"
        @click="start(starter.id)"
      >
        <span class="material-symbols-outlined text-[15px] leading-none text-dim" aria-hidden="true">{{ starter.icon }}</span>
        <span>{{ starter.title }}</span>
      </button>
    </div>
    <button
      type="button"
      data-testid="office-guide-hide"
      class="flex flex-none cursor-pointer items-center border-0 bg-transparent p-0.5 text-dim hover:text-fg"
      :aria-label="t('officeGuide.hide')"
      :data-tip="t('officeGuide.hide')"
      @click="setOfficeGuideHidden(place, true)"
    >
      <span class="material-symbols-outlined text-[16px] leading-none" aria-hidden="true">close</span>
    </button>
  </div>
</template>
