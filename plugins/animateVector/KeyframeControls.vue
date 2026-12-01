<script setup lang="ts">
import { useI18n } from "vue-i18n";
import { EASINGS, type Easing, type Keyframe } from "./animation";
import { ANIMATE_MESSAGES } from "./i18n";

// For the chosen object: add a keyframe at the play head; for the chosen keyframe: its time, its easing, delete.
defineProps<{ name: string; keyframe: Keyframe | null; time: number; duration: number; canAdd: boolean }>();
const emit = defineEmits<{ add: []; setTime: [t: number]; setEasing: [easing: Easing]; remove: [] }>();

const { t } = useI18n({ messages: ANIMATE_MESSAGES });

const TIME_STEP_S = 0.01;

function setTime(event: Event) {
  if (!(event.target instanceof HTMLInputElement) || event.target.value.trim() === "") return;
  const value = Number(event.target.value);
  if (Number.isFinite(value)) emit("setTime", value);
}

function setEasing(event: Event) {
  const easing = EASINGS.find((each) => event.target instanceof HTMLSelectElement && each === event.target.value);
  if (easing) emit("setEasing", easing);
}
</script>

<template>
  <section class="flex flex-col gap-2" data-testid="animate-keyframe-controls">
    <div class="flex flex-wrap items-center gap-2">
      <span class="font-semibold">{{ name }}</span>
      <button
        type="button"
        data-testid="animate-add-keyframe"
        class="inline-flex items-center gap-1 rounded border border-gray-300 px-2 py-1 hover:bg-gray-100 disabled:opacity-50"
        :disabled="!canAdd"
        @click="emit('add')"
      >
        <span class="material-symbols-outlined" aria-hidden="true">add</span>{{ t("animateVector.timeline.add", { time: time.toFixed(2) }) }}
      </button>
    </div>
    <div v-if="keyframe" class="grid grid-cols-[7rem_minmax(0,1fr)] items-center gap-x-3 gap-y-1">
      <label for="animate-key-time" class="text-gray-700">{{ t("animateVector.timeline.time") }}</label>
      <!-- Moved when the field is left: a time typed digit by digit passes through other keyframes' times. -->
      <input
        id="animate-key-time"
        type="number"
        min="0"
        :max="duration"
        :step="TIME_STEP_S"
        class="w-full min-w-0 rounded border border-gray-300 px-2 py-1"
        :value="keyframe.t"
        @change="setTime"
      />
      <label for="animate-key-easing" class="text-gray-700">{{ t("animateVector.timeline.easing") }}</label>
      <select id="animate-key-easing" class="w-full min-w-0 rounded border border-gray-300 px-2 py-1" :value="keyframe.easing" @change="setEasing">
        <option v-for="easing in EASINGS" :key="easing" :value="easing">{{ t(`animateVector.easings.${easing}`) }}</option>
      </select>
      <span />
      <button
        type="button"
        data-testid="animate-remove-keyframe"
        class="inline-flex w-fit items-center gap-1 rounded border border-gray-300 px-2 py-1 hover:bg-gray-100"
        @click="emit('remove')"
      >
        <span class="material-symbols-outlined" aria-hidden="true">delete</span>{{ t("animateVector.timeline.remove") }}
      </button>
    </div>
  </section>
</template>
