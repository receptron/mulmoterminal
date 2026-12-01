<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import { BLEND_MODES, FONT_FAMILIES, GRADIENTS, IMAGE_FITS, MAX_WEIGHT, MIN_WEIGHT, SHAPES, TEXT_ALIGNS, type Layer } from "./layers";
import ToneSliders from "./ToneSliders.vue";
import { COMPOSE_MESSAGES } from "./i18n";

const props = defineProps<{ layer: Layer }>();
// `change` while a value is being set (it redraws), `commit` once it is set (it is kept).
const emit = defineEmits<{ change: [changes: Record<string, unknown>]; commit: [] }>();

const { t } = useI18n({ messages: COMPOSE_MESSAGES });

const BOX_FIELDS = ["x", "y", "width", "height", "rotation", "opacity"] as const;
const WEIGHT_STEP = 100;
const WEIGHTS = Array.from({ length: (MAX_WEIGHT - MIN_WEIGHT) / WEIGHT_STEP + 1 }, (_unused, index) => MIN_WEIGHT + index * WEIGHT_STEP);
// The browser's colour input takes #rrggbb only: a translucent colour shows as its opaque base, and picking one sets it opaque.
const OPAQUE_LENGTH = "#rrggbb".length;
const WHITE = "#ffffff";
const BLACK = "#000000";

const locked = computed(() => props.layer.locked === true);
const asColour = (colour: string | null): string => (colour ?? BLACK).slice(0, OPAQUE_LENGTH);

const valueOf = (event: Event): string | null =>
  event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement || event.target instanceof HTMLTextAreaElement
    ? event.target.value
    : null;

function setText(field: string, event: Event) {
  const value = valueOf(event);
  if (value !== null) emit("change", { [field]: value });
}

/** The field's number, or null while it is emptied mid-typing (which is not zero). */
function numberOf(event: Event): number | null {
  const value = valueOf(event);
  return value !== null && value.trim() !== "" && Number.isFinite(Number(value)) ? Number(value) : null;
}

function setNumber(field: string, event: Event) {
  const value = numberOf(event);
  if (value !== null) emit("change", { [field]: value });
}

/** A one-step choice (a select, a checkbox): changed and kept at once. */
function choose(changes: Record<string, unknown>) {
  emit("change", changes);
  emit("commit");
}

function chooseText(field: string, event: Event) {
  const value = valueOf(event);
  if (value !== null) choose({ [field]: value });
}

const checked = (event: Event): boolean => event.target instanceof HTMLInputElement && event.target.checked;

const gradientChanges = (on: boolean) =>
  props.layer.kind === "fill" && on ? { gradient: { kind: "linear", from: props.layer.colour, to: WHITE, angle: 0 } } : { gradient: undefined };

function setGradient(field: string, value: unknown) {
  if (props.layer.kind === "fill" && props.layer.gradient) emit("change", { gradient: { ...props.layer.gradient, [field]: value } });
}
</script>

<template>
  <section class="flex flex-col gap-2" data-testid="compose-properties">
    <h3 class="text-xs font-semibold uppercase tracking-wide text-gray-500">{{ t("composeLayers.properties.title") }}</h3>
    <p v-if="locked" class="text-gray-500" data-testid="compose-locked-note">{{ t("composeLayers.properties.locked") }}</p>
    <fieldset :disabled="locked" class="grid grid-cols-[7rem_minmax(0,1fr)] items-center gap-x-3 gap-y-1">
      <label for="compose-name" class="text-gray-700">{{ t("composeLayers.properties.name") }}</label>
      <!-- Renamed when the field is left, not per keystroke: a name passing through one already taken would be numbered mid-typing. -->
      <input id="compose-name" class="w-full min-w-0 rounded border border-gray-300 px-2 py-1" :value="layer.name" @change="chooseText('name', $event)" />
      <template v-for="field in BOX_FIELDS" :key="field">
        <label :for="`compose-${field}`" class="text-gray-700">{{ t(`composeLayers.properties.${field}`) }}</label>
        <input
          :id="`compose-${field}`"
          type="number"
          class="w-full min-w-0 rounded border border-gray-300 px-2 py-1"
          :value="Math.round(layer[field] * 10) / 10"
          @input="setNumber(field, $event)"
          @change="emit('commit')"
        />
      </template>

      <label for="compose-blend" class="text-gray-700">{{ t("composeLayers.properties.blend") }}</label>
      <select
        id="compose-blend"
        class="w-full min-w-0 rounded border border-gray-300 px-2 py-1"
        :value="layer.blend ?? 'normal'"
        @change="chooseText('blend', $event)"
      >
        <option v-for="mode in BLEND_MODES" :key="mode" :value="mode">{{ t(`composeLayers.blends.${mode}`) }}</option>
      </select>

      <template v-if="layer.kind === 'image'">
        <span class="text-gray-700">{{ t("composeLayers.properties.path") }}</span>
        <span class="truncate text-gray-500" :title="layer.path">{{ layer.path }}</span>
        <label for="compose-fit" class="text-gray-700">{{ t("composeLayers.properties.fit") }}</label>
        <select id="compose-fit" class="w-full min-w-0 rounded border border-gray-300 px-2 py-1" :value="layer.fit" @change="chooseText('fit', $event)">
          <option v-for="fit in IMAGE_FITS" :key="fit" :value="fit">{{ t(`composeLayers.fits.${fit}`) }}</option>
        </select>
        <ToneSliders :adjustments="layer.adjustments" @change="emit('change', $event)" @commit="emit('commit')" />
      </template>

      <template v-else-if="layer.kind === 'text'">
        <label for="compose-text" class="text-gray-700">{{ t("composeLayers.properties.text") }}</label>
        <textarea
          id="compose-text"
          rows="3"
          class="w-full min-w-0 rounded border border-gray-300 px-2 py-1"
          :value="layer.text"
          @input="setText('text', $event)"
          @change="emit('commit')"
        />
        <label for="compose-font" class="text-gray-700">{{ t("composeLayers.properties.font") }}</label>
        <select id="compose-font" class="w-full min-w-0 rounded border border-gray-300 px-2 py-1" :value="layer.font" @change="chooseText('font', $event)">
          <option v-for="font in FONT_FAMILIES" :key="font" :value="font">{{ t(`composeLayers.fonts.${font}`) }}</option>
        </select>
        <label for="compose-size" class="text-gray-700">{{ t("composeLayers.properties.size") }}</label>
        <input
          id="compose-size"
          type="number"
          min="1"
          class="w-full min-w-0 rounded border border-gray-300 px-2 py-1"
          :value="layer.size"
          @input="setNumber('size', $event)"
          @change="emit('commit')"
        />
        <label for="compose-weight" class="text-gray-700">{{ t("composeLayers.properties.weight") }}</label>
        <select
          id="compose-weight"
          class="w-full min-w-0 rounded border border-gray-300 px-2 py-1"
          :value="layer.weight"
          @change="choose({ weight: Number(valueOf($event)) })"
        >
          <option v-for="weight in WEIGHTS" :key="weight" :value="weight">{{ weight }}</option>
        </select>
        <label for="compose-align" class="text-gray-700">{{ t("composeLayers.properties.align") }}</label>
        <select id="compose-align" class="w-full min-w-0 rounded border border-gray-300 px-2 py-1" :value="layer.align" @change="chooseText('align', $event)">
          <option v-for="align in TEXT_ALIGNS" :key="align" :value="align">{{ t(`composeLayers.aligns.${align}`) }}</option>
        </select>
        <label for="compose-colour" class="text-gray-700">{{ t("composeLayers.properties.colour") }}</label>
        <input id="compose-colour" type="color" :value="asColour(layer.colour)" @input="setText('colour', $event)" @change="emit('commit')" />
      </template>

      <template v-else-if="layer.kind === 'shape'">
        <label for="compose-shape" class="text-gray-700">{{ t("composeLayers.properties.shape") }}</label>
        <select id="compose-shape" class="w-full min-w-0 rounded border border-gray-300 px-2 py-1" :value="layer.shape" @change="chooseText('shape', $event)">
          <option v-for="shape in SHAPES" :key="shape" :value="shape">{{ t(`composeLayers.shapes.${shape}`) }}</option>
        </select>
        <template v-for="part in ['fill', 'stroke'] as const" :key="part">
          <template v-if="part === 'stroke' || layer.shape !== 'line'">
            <span class="text-gray-700">{{ t(`composeLayers.properties.${part}`) }}</span>
            <span class="flex items-center gap-2">
              <input
                :id="`compose-${part}`"
                type="color"
                :aria-label="t(`composeLayers.properties.${part}`)"
                :disabled="layer[part] === null"
                :value="asColour(layer[part])"
                @input="setText(part, $event)"
                @change="emit('commit')"
              />
              <label class="inline-flex items-center gap-1">
                <input
                  type="checkbox"
                  :data-testid="`compose-${part}-none`"
                  :checked="layer[part] === null"
                  @change="choose({ [part]: checked($event) ? null : BLACK })"
                />{{ t("composeLayers.properties.none") }}
              </label>
            </span>
          </template>
        </template>
        <label for="compose-stroke-width" class="text-gray-700">{{ t("composeLayers.properties.strokeWidth") }}</label>
        <input
          id="compose-stroke-width"
          type="number"
          min="0"
          class="w-full min-w-0 rounded border border-gray-300 px-2 py-1"
          :value="layer.strokeWidth"
          @input="setNumber('strokeWidth', $event)"
          @change="emit('commit')"
        />
        <template v-if="layer.shape === 'rectangle'">
          <label for="compose-corner-radius" class="text-gray-700">{{ t("composeLayers.properties.cornerRadius") }}</label>
          <input
            id="compose-corner-radius"
            type="number"
            min="0"
            class="w-full min-w-0 rounded border border-gray-300 px-2 py-1"
            :value="layer.cornerRadius"
            @input="setNumber('cornerRadius', $event)"
            @change="emit('commit')"
          />
        </template>
      </template>

      <template v-else>
        <span class="text-gray-700">{{ t("composeLayers.properties.gradient") }}</span>
        <label class="inline-flex items-center gap-1">
          <input type="checkbox" data-testid="compose-gradient" :checked="layer.gradient !== undefined" @change="choose(gradientChanges(checked($event)))" />{{
            t("composeLayers.properties.useGradient")
          }}
        </label>
        <template v-if="layer.gradient">
          <label for="compose-gradient-kind" class="text-gray-700">{{ t("composeLayers.properties.gradientKind") }}</label>
          <select
            id="compose-gradient-kind"
            class="w-full min-w-0 rounded border border-gray-300 px-2 py-1"
            :value="layer.gradient.kind"
            @change="
              setGradient('kind', valueOf($event));
              emit('commit');
            "
          >
            <option v-for="kind in GRADIENTS" :key="kind" :value="kind">{{ t(`composeLayers.gradients.${kind}`) }}</option>
          </select>
          <label for="compose-gradient-from" class="text-gray-700">{{ t("composeLayers.properties.from") }}</label>
          <input
            id="compose-gradient-from"
            type="color"
            :value="asColour(layer.gradient.from)"
            @input="setGradient('from', valueOf($event))"
            @change="emit('commit')"
          />
          <label for="compose-gradient-to" class="text-gray-700">{{ t("composeLayers.properties.to") }}</label>
          <input
            id="compose-gradient-to"
            type="color"
            :value="asColour(layer.gradient.to)"
            @input="setGradient('to', valueOf($event))"
            @change="emit('commit')"
          />
          <template v-if="layer.gradient.kind === 'linear'">
            <label for="compose-gradient-angle" class="text-gray-700">{{ t("composeLayers.properties.angle") }}</label>
            <input
              id="compose-gradient-angle"
              type="number"
              class="w-full min-w-0 rounded border border-gray-300 px-2 py-1"
              :value="layer.gradient.angle"
              @input="numberOf($event) !== null && setGradient('angle', numberOf($event))"
              @change="emit('commit')"
            />
          </template>
        </template>
        <template v-else>
          <label for="compose-fill-colour" class="text-gray-700">{{ t("composeLayers.properties.colour") }}</label>
          <input id="compose-fill-colour" type="color" :value="asColour(layer.colour)" @input="setText('colour', $event)" @change="emit('commit')" />
        </template>
      </template>
    </fieldset>
  </section>
</template>
