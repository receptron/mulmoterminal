<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import { FULL_OPACITY, LINE_CAPS, LINE_JOINS, type Stroke, type VectorObject } from "./objects";
import { DRAW_MESSAGES } from "./i18n";

// The selected object's name, opacity, fill and outline. A group has no paint of its own: only its name and opacity.
const props = defineProps<{ object: VectorObject }>();
// `change` while a value is being set (it redraws), `commit` once it is set (it is kept).
const emit = defineEmits<{ change: [changes: Record<string, unknown>]; commit: [] }>();

const { t } = useI18n({ messages: DRAW_MESSAGES });

// The browser's colour input takes #rrggbb only: a translucent colour shows as its opaque base, and picking one sets it opaque.
const OPAQUE_LENGTH = "#rrggbb".length;
const BLACK = "#000000";
const NEW_STROKE: Stroke = { colour: BLACK, width: 2, cap: "butt", join: "miter" };

const locked = computed(() => props.object.locked === true);
const paint = computed(() => (props.object.kind === "group" ? null : { fill: props.object.fill, stroke: props.object.stroke }));
// A line and an open path are never filled (the document drops a fill on them), so they are not offered one.
const fillable = computed(() => props.object.kind !== "line" && !(props.object.kind === "path" && !props.object.closed));
const asColour = (colour: string | null | undefined): string => (colour ?? BLACK).slice(0, OPAQUE_LENGTH);

const valueOf = (event: Event): string | null =>
  event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement ? event.target.value : null;
const checked = (event: Event): boolean => event.target instanceof HTMLInputElement && event.target.checked;

/** A one-step choice (a checkbox, a select, a field left): changed and kept at once. */
function choose(changes: Record<string, unknown>) {
  emit("change", changes);
  emit("commit");
}

function setOpacity(event: Event) {
  const value = valueOf(event);
  if (value !== null && value.trim() !== "" && Number.isFinite(Number(value))) emit("change", { opacity: Number(value) });
}

/** The outline with `changes` laid over it (read again, like every edit); a change to an outline that is off turns it on. */
function strokeWith(changes: Record<string, unknown>): Record<string, unknown> {
  return { stroke: { ...(paint.value?.stroke ?? NEW_STROKE), ...changes } };
}

function setStrokeWidth(event: Event) {
  const value = valueOf(event);
  if (value !== null && value.trim() !== "" && Number.isFinite(Number(value))) emit("change", strokeWith({ width: Number(value) }));
}

/** Dashes typed as numbers separated by spaces or commas; anything unreadable or empty is a solid line. */
function setDash(event: Event) {
  const value = valueOf(event) ?? "";
  const dash = value
    .split(/[\s,]+/)
    .filter((part) => part !== "")
    .map(Number);
  choose(strokeWith({ dash: dash.length > 0 && dash.every((part) => Number.isFinite(part) && part > 0) ? dash : undefined }));
}

const dashText = computed(() => paint.value?.stroke?.dash?.join(" ") ?? "");
</script>

<template>
  <section class="flex flex-col gap-2" data-testid="draw-paint">
    <h3 class="text-xs font-semibold uppercase tracking-wide text-gray-500">{{ t("drawVector.paint.title") }}</h3>
    <p v-if="locked" class="text-gray-500" data-testid="draw-paint-locked">{{ t("drawVector.locked", { name: object.name }) }}</p>
    <fieldset :disabled="locked" class="grid grid-cols-[7rem_minmax(0,1fr)] items-center gap-x-3 gap-y-1">
      <label for="draw-name" class="text-gray-700">{{ t("drawVector.paint.name") }}</label>
      <!-- Renamed when the field is left, not per keystroke: a name passing through one already taken would be numbered mid-typing. -->
      <input id="draw-name" class="w-full min-w-0 rounded border border-gray-300 px-2 py-1" :value="object.name" @change="choose({ name: valueOf($event) })" />
      <label for="draw-opacity" class="text-gray-700">{{ t("drawVector.paint.opacity") }}</label>
      <input
        id="draw-opacity"
        type="number"
        min="0"
        :max="FULL_OPACITY"
        class="w-full min-w-0 rounded border border-gray-300 px-2 py-1"
        :value="object.opacity"
        @input="setOpacity"
        @change="emit('commit')"
      />
      <template v-if="paint">
        <template v-if="fillable">
          <span class="text-gray-700">{{ t("drawVector.paint.fill") }}</span>
          <span class="flex items-center gap-2">
            <input
              id="draw-fill"
              type="color"
              :aria-label="t('drawVector.paint.fill')"
              :disabled="paint.fill === null"
              :value="asColour(paint.fill)"
              @input="emit('change', { fill: valueOf($event) })"
              @change="emit('commit')"
            />
            <label class="inline-flex items-center gap-1">
              <input type="checkbox" data-testid="draw-fill-none" :checked="paint.fill === null" @change="choose({ fill: checked($event) ? null : BLACK })" />{{
                t("drawVector.paint.none")
              }}
            </label>
          </span>
        </template>
        <span class="text-gray-700">{{ t("drawVector.paint.stroke") }}</span>
        <span class="flex items-center gap-2">
          <input
            id="draw-stroke"
            type="color"
            :aria-label="t('drawVector.paint.stroke')"
            :disabled="paint.stroke === null"
            :value="asColour(paint.stroke?.colour)"
            @input="emit('change', strokeWith({ colour: valueOf($event) ?? BLACK }))"
            @change="emit('commit')"
          />
          <label class="inline-flex items-center gap-1">
            <input
              type="checkbox"
              data-testid="draw-stroke-none"
              :checked="paint.stroke === null"
              @change="choose(checked($event) ? { stroke: null } : strokeWith({}))"
            />{{ t("drawVector.paint.none") }}
          </label>
        </span>
        <template v-if="paint.stroke">
          <label for="draw-stroke-width" class="text-gray-700">{{ t("drawVector.paint.width") }}</label>
          <input
            id="draw-stroke-width"
            type="number"
            min="0"
            class="w-full min-w-0 rounded border border-gray-300 px-2 py-1"
            :value="paint.stroke.width"
            @input="setStrokeWidth"
            @change="emit('commit')"
          />
          <label for="draw-dash" class="text-gray-700">{{ t("drawVector.paint.dash") }}</label>
          <input id="draw-dash" class="w-full min-w-0 rounded border border-gray-300 px-2 py-1" :value="dashText" placeholder="4 2" @change="setDash" />
          <label for="draw-cap" class="text-gray-700">{{ t("drawVector.paint.cap") }}</label>
          <select
            id="draw-cap"
            class="w-full min-w-0 rounded border border-gray-300 px-2 py-1"
            :value="paint.stroke.cap"
            @change="choose(strokeWith({ cap: valueOf($event) ?? 'butt' }))"
          >
            <option v-for="cap in LINE_CAPS" :key="cap" :value="cap">{{ t(`drawVector.paint.caps.${cap}`) }}</option>
          </select>
          <label for="draw-join" class="text-gray-700">{{ t("drawVector.paint.join") }}</label>
          <select
            id="draw-join"
            class="w-full min-w-0 rounded border border-gray-300 px-2 py-1"
            :value="paint.stroke.join"
            @change="choose(strokeWith({ join: valueOf($event) ?? 'miter' }))"
          >
            <option v-for="join in LINE_JOINS" :key="join" :value="join">{{ t(`drawVector.paint.joins.${join}`) }}</option>
          </select>
        </template>
      </template>
    </fieldset>
  </section>
</template>
