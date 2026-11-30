<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import { ADJUSTMENT_SPECS, formatAdjustment, type AdjustmentName } from "./adjustments";
import { invertShape, newMask } from "./maskEditing";
import { MASKABLE, MAX_MASKS, MAX_NAME_LENGTH, type Mask, type MaskShape } from "./masks";
import { BRUSH_MAX_SIZE, BRUSH_MIN_SIZE, type BrushTool } from "./brush.js";
import { RETOUCH_MESSAGES } from "./i18n";

const props = defineProps<{
  masks: readonly Mask[];
  selected: number | null;
  disabled: boolean;
  /** Width / height of the finished frame, which a new brush's grid is shaped to. */
  aspect: number;
  tool: BrushTool;
}>();
const emit = defineEmits<{ update: [masks: Mask[]]; select: [index: number | null]; commit: []; tool: [tool: BrushTool] }>();

const { t } = useI18n({ messages: RETOUCH_MESSAGES });

const PERCENT = 100;
const KIND_ICONS: Record<MaskShape["kind"], string> = { linear: "gradient", radial: "radio_button_unchecked", brush: "brush" };

function setTool(name: "size" | "softness", event: Event) {
  if (!(event.target instanceof HTMLInputElement)) return;
  emit("tool", { ...props.tool, [name]: Number(event.target.value) });
}
const MASKABLE_SPECS = ADJUSTMENT_SPECS.filter((spec) => MASKABLE.includes(spec.name));
const current = computed(() => (props.selected === null ? null : (props.masks[props.selected] ?? null)));

function replaceCurrent(change: (mask: Mask) => Mask) {
  if (props.selected === null || !current.value) return;
  emit(
    "update",
    props.masks.map((mask, index) => (index === props.selected ? change(mask) : mask)),
  );
}

/** A button's edit, kept at once: unlike a slider there is no later `change` to persist on. */
function editNow(change: (mask: Mask) => Mask) {
  replaceCurrent(change);
  emit("commit");
}

function add(kind: MaskShape["kind"]) {
  const mask = newMask(kind, props.masks, props.aspect);
  if (!mask) return;
  emit("update", [...props.masks, mask]);
  emit("select", props.masks.length);
  emit("commit");
}

function remove() {
  if (props.selected === null) return;
  emit(
    "update",
    props.masks.filter((_mask, index) => index !== props.selected),
  );
  emit("select", null);
  emit("commit");
}

function rename(event: Event) {
  if (!(event.target instanceof HTMLInputElement)) return;
  const name = event.target.value.trim().slice(0, MAX_NAME_LENGTH);
  // An empty name would be renamed "mask N" on the way back; keeping the old one is less surprising.
  if (name === "") {
    event.target.value = current.value?.name ?? "";
    return;
  }
  editNow((mask) => ({ ...mask, name }));
}

function setValue(name: AdjustmentName, event: Event) {
  if (!(event.target instanceof HTMLInputElement)) return;
  const value = Number(event.target.value);
  replaceCurrent((mask) => ({ ...mask, adjustments: { ...mask.adjustments, [name]: value } }));
}

function setFeather(event: Event) {
  if (!(event.target instanceof HTMLInputElement)) return;
  const feather = Number(event.target.value);
  replaceCurrent((mask) => (mask.shape.kind === "radial" ? { ...mask, shape: { ...mask.shape, feather } } : mask));
}

const valueOf = (name: AdjustmentName): number => current.value?.adjustments[name] ?? 0;

const toggle = (index: number) => emit("select", props.selected === index ? null : index);
</script>

<template>
  <section class="flex flex-col gap-2" data-testid="retouch-masks">
    <h3 class="text-xs font-semibold uppercase tracking-wide text-gray-500">{{ t("retouchPhoto.masks.title") }}</h3>
    <div class="flex flex-wrap gap-2">
      <button
        type="button"
        data-testid="retouch-mask-add-linear"
        class="inline-flex items-center gap-1 rounded border border-gray-300 px-2 py-1 hover:bg-gray-100 disabled:opacity-50"
        :disabled="disabled || masks.length >= MAX_MASKS"
        @click="add('linear')"
      >
        <span class="material-symbols-outlined" aria-hidden="true">gradient</span>{{ t("retouchPhoto.masks.addLinear") }}
      </button>
      <button
        type="button"
        data-testid="retouch-mask-add-radial"
        class="inline-flex items-center gap-1 rounded border border-gray-300 px-2 py-1 hover:bg-gray-100 disabled:opacity-50"
        :disabled="disabled || masks.length >= MAX_MASKS"
        @click="add('radial')"
      >
        <span class="material-symbols-outlined" aria-hidden="true">radio_button_unchecked</span>{{ t("retouchPhoto.masks.addRadial") }}
      </button>
      <button
        type="button"
        data-testid="retouch-mask-add-brush"
        class="inline-flex items-center gap-1 rounded border border-gray-300 px-2 py-1 hover:bg-gray-100 disabled:opacity-50"
        :disabled="disabled || masks.length >= MAX_MASKS"
        @click="add('brush')"
      >
        <span class="material-symbols-outlined" aria-hidden="true">brush</span>{{ t("retouchPhoto.masks.addBrush") }}
      </button>
      <button
        v-for="(mask, index) in masks"
        :key="index"
        type="button"
        :data-testid="`retouch-mask-${index}`"
        :disabled="disabled"
        class="inline-flex items-center gap-1 rounded border border-gray-300 px-2 py-1 hover:bg-gray-100 aria-pressed:border-gray-700 aria-pressed:bg-gray-200 disabled:opacity-50"
        :aria-pressed="selected === index"
        @click="toggle(index)"
      >
        <span class="material-symbols-outlined" aria-hidden="true">{{ KIND_ICONS[mask.shape.kind] }}</span>{{ mask.name }}
      </button>
    </div>
    <div v-if="current" class="flex flex-col gap-2 rounded border border-gray-200 p-2" data-testid="retouch-mask-editor">
      <div class="flex flex-wrap items-center gap-2">
        <label for="retouch-mask-name" class="text-gray-700">{{ t("retouchPhoto.masks.name") }}</label>
        <input
          id="retouch-mask-name"
          :key="selected ?? -1"
          type="text"
          class="min-w-0 flex-1 rounded border border-gray-300 px-2 py-1"
          :maxlength="MAX_NAME_LENGTH"
          :disabled="disabled"
          :value="current.name"
          @change="rename"
        />
        <button
          type="button"
          data-testid="retouch-mask-invert"
          :disabled="disabled"
          class="inline-flex items-center gap-1 rounded border border-gray-300 px-2 py-1 hover:bg-gray-100 disabled:opacity-50"
          @click="editNow((mask) => ({ ...mask, shape: invertShape(mask.shape) }))"
        >
          <span class="material-symbols-outlined" aria-hidden="true">invert_colors</span>{{ t("retouchPhoto.masks.invert") }}
        </button>
        <button
          type="button"
          data-testid="retouch-mask-remove"
          :disabled="disabled"
          class="inline-flex items-center gap-1 rounded border border-gray-300 px-2 py-1 hover:bg-gray-100 disabled:opacity-50"
          @click="remove"
        >
          <span class="material-symbols-outlined" aria-hidden="true">delete</span>{{ t("retouchPhoto.masks.remove") }}
        </button>
      </div>
      <div class="grid grid-cols-[8rem_1fr_3rem] items-center gap-x-3 gap-y-1">
        <template v-if="current.shape.kind === 'brush'">
          <label for="retouch-brush-size" class="text-gray-700">{{ t("retouchPhoto.masks.brushSize") }}</label>
          <input
            id="retouch-brush-size"
            type="range"
            :min="BRUSH_MIN_SIZE"
            :max="BRUSH_MAX_SIZE"
            step="1"
            :value="tool.size"
            :disabled="disabled"
            class="w-full"
            @input="setTool('size', $event)"
          />
          <span class="text-right tabular-nums text-gray-600">{{ tool.size }}</span>
          <label for="retouch-brush-softness" class="text-gray-700">{{ t("retouchPhoto.masks.brushSoftness") }}</label>
          <input
            id="retouch-brush-softness"
            type="range"
            min="0"
            :max="PERCENT"
            step="1"
            :value="tool.softness"
            :disabled="disabled"
            class="w-full"
            @input="setTool('softness', $event)"
          />
          <span class="text-right tabular-nums text-gray-600">{{ tool.softness }}</span>
          <span class="text-gray-700">{{ t("retouchPhoto.masks.paintHint") }}</span>
          <button
            type="button"
            data-testid="retouch-brush-erase"
            class="col-span-2 inline-flex w-fit items-center gap-1 rounded border border-gray-300 px-2 py-1 hover:bg-gray-100 disabled:opacity-50 aria-pressed:bg-gray-200"
            :aria-pressed="tool.erase"
            :disabled="disabled"
            @click="emit('tool', { ...tool, erase: !tool.erase })"
          >
            <span class="material-symbols-outlined" aria-hidden="true">ink_eraser</span>{{ t("retouchPhoto.masks.erase") }}
          </button>
        </template>
        <template v-if="current.shape.kind === 'radial'">
          <label for="retouch-mask-feather" class="text-gray-700">{{ t("retouchPhoto.masks.feather") }}</label>
          <input
            id="retouch-mask-feather"
            type="range"
            min="0"
            :max="PERCENT"
            step="1"
            :value="current.shape.feather"
            :disabled="disabled"
            class="w-full"
            @input="setFeather"
            @change="emit('commit')"
          />
          <span class="text-right tabular-nums text-gray-600">{{ current.shape.feather }}</span>
        </template>
        <template v-for="spec in MASKABLE_SPECS" :key="spec.name">
          <label :for="`retouch-mask-${spec.name}`" class="text-gray-700">{{ t(`retouchPhoto.adjustments.${spec.name}`) }}</label>
          <input
            :id="`retouch-mask-${spec.name}`"
            type="range"
            :min="spec.min"
            :max="spec.max"
            :step="spec.step"
            :value="valueOf(spec.name)"
            :disabled="disabled"
            class="w-full"
            @input="setValue(spec.name, $event)"
            @change="emit('commit')"
          />
          <span class="text-right tabular-nums text-gray-600">{{ formatAdjustment(spec.name, valueOf(spec.name)) }}</span>
        </template>
      </div>
    </div>
  </section>
</template>
