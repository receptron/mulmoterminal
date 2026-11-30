<script setup lang="ts">
import { useI18n } from "vue-i18n";
import { ADJUSTMENT_SPECS, formatAdjustment, type AdjustmentName, type Adjustments } from "../retouchPhoto/adjustments";
import { MASKABLE } from "../retouchPhoto/masks";
import { RETOUCH_MESSAGES } from "../retouchPhoto/i18n";
import { COMPOSE_MESSAGES } from "./i18n";
import type { UiLocale } from "../../src/composables/uiLanguage";

// A photo layer's own light and colour, the sliders retouchPhoto's masks have, labelled in retouchPhoto's words.
const props = defineProps<{ adjustments: Partial<Adjustments> | undefined }>();
const emit = defineEmits<{ change: [changes: Record<string, unknown>]; commit: [] }>();

// One message set: a component has one local i18n scope, so a second useI18n would return the first and miss these words.
const withRetouchWords = (locale: UiLocale) => ({ ...COMPOSE_MESSAGES[locale], ...RETOUCH_MESSAGES[locale] });
const MESSAGES = {
  en: withRetouchWords("en"),
  ja: withRetouchWords("ja"),
  ko: withRetouchWords("ko"),
  "zh-CN": withRetouchWords("zh-CN"),
  "zh-TW": withRetouchWords("zh-TW"),
} satisfies Record<UiLocale, unknown>;
const { t } = useI18n({ messages: MESSAGES });

const SPECS = ADJUSTMENT_SPECS.filter((spec) => MASKABLE.includes(spec.name));

const valueOf = (name: AdjustmentName): number => props.adjustments?.[name] ?? 0;

function set(name: AdjustmentName, event: Event) {
  if (event.target instanceof HTMLInputElement) emit("change", { adjustments: { ...props.adjustments, [name]: Number(event.target.value) } });
}

function reset() {
  emit("change", { adjustments: undefined });
  emit("commit");
}
</script>

<template>
  <div class="col-span-2 mt-1 flex flex-col gap-1" data-testid="compose-tone">
    <div class="flex items-center justify-between">
      <h4 class="text-xs font-semibold uppercase tracking-wide text-gray-500">{{ t("composeLayers.properties.adjustments") }}</h4>
      <button
        type="button"
        data-testid="compose-tone-reset"
        class="inline-flex items-center gap-1 rounded border border-gray-300 px-2 py-0.5 text-xs hover:bg-gray-100 disabled:opacity-50"
        :disabled="adjustments === undefined"
        @click="reset"
      >
        <span class="material-symbols-outlined" aria-hidden="true">restart_alt</span>{{ t("composeLayers.properties.resetAdjustments") }}
      </button>
    </div>
    <div class="grid grid-cols-[7rem_minmax(0,1fr)_3rem] items-center gap-x-3 gap-y-1">
      <template v-for="spec in SPECS" :key="spec.name">
        <label :for="`compose-tone-${spec.name}`" class="text-gray-700">{{ t(`retouchPhoto.adjustments.${spec.name}`) }}</label>
        <input
          :id="`compose-tone-${spec.name}`"
          type="range"
          :min="spec.min"
          :max="spec.max"
          :step="spec.step"
          :value="valueOf(spec.name)"
          class="w-full"
          @input="set(spec.name, $event)"
          @change="emit('commit')"
        />
        <span class="text-right tabular-nums text-gray-600">{{ formatAdjustment(spec.name, valueOf(spec.name)) }}</span>
      </template>
    </div>
  </div>
</template>
