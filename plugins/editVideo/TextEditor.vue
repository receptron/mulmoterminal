<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import { MAX_TEXT_LENGTH, TEXT_POSITIONS, type TimedText } from "./edit";
import { snapTime } from "./clipEditing";
import { roomForText } from "./textEditing";
import { formatTime, startsAfterEnd } from "./timeline";
import { EDIT_VIDEO_MESSAGES } from "./i18n";

// The timed text as controls: every change is an event naming the row, and the card applies it to its edit.
const props = defineProps<{ texts: readonly TimedText[]; length: number; time: number; selected: number | null }>();
const emit = defineEmits<{
  add: [words: string];
  setWords: [index: number, words: string];
  setStart: [index: number, seconds: number];
  setEnd: [index: number, seconds: number];
  setPosition: [index: number, position: TimedText["position"]];
  moveToPlayHead: [index: number];
  remove: [index: number];
  jump: [index: number];
  select: [index: number];
}>();

const { t } = useI18n({ messages: EDIT_VIDEO_MESSAGES });

const TIME_STEP_S = 0.01;
const WORDS_ROWS = 2;

const canAdd = computed(() => roomForText(props.texts.length, props.length));

/** What a field shows again after a change: the edit's value, until the card's answer replaces it. A change the card
 *  refused, or clamped back to the same value, would otherwise leave what was typed on screen. */
function showAgain(field: HTMLInputElement | HTMLTextAreaElement, value: string | number) {
  field.value = String(value);
}

function changeWords(index: number, event: Event) {
  if (!(event.target instanceof HTMLTextAreaElement)) return;
  const typed = event.target.value;
  showAgain(event.target, props.texts[index]?.text ?? "");
  emit("setWords", index, typed);
}

/** The seconds typed in a time field, or null for nothing usable; the field shows the edit's time again either way.
 *  Applied when the field is left: a time typed digit by digit passes through times the user did not mean. */
function typedSeconds(event: Event, shown: number | undefined): number | null {
  if (!(event.target instanceof HTMLInputElement)) return null;
  const typed = event.target.value.trim();
  showAgain(event.target, shown === undefined ? "" : snapTime(shown));
  const seconds = Number(typed);
  return typed === "" || !Number.isFinite(seconds) ? null : seconds;
}

function changeStart(index: number, event: Event) {
  const seconds = typedSeconds(event, props.texts[index]?.start);
  if (seconds !== null) emit("setStart", index, seconds);
}

function changeEnd(index: number, event: Event) {
  const seconds = typedSeconds(event, props.texts[index]?.end);
  if (seconds !== null) emit("setEnd", index, seconds);
}

function changePosition(index: number, event: Event) {
  const position = TEXT_POSITIONS.find((each) => event.target instanceof HTMLSelectElement && each === event.target.value);
  if (position) emit("setPosition", index, position);
}
</script>

<template>
  <section class="flex flex-col gap-2" data-testid="edit-video-text-editor">
    <div class="flex flex-wrap items-center justify-between gap-2">
      <h3 class="font-semibold">{{ t("editVideo.texts") }}</h3>
      <button
        type="button"
        data-testid="edit-video-add-text"
        class="inline-flex items-center gap-1 rounded border border-gray-300 px-2 py-1 hover:bg-gray-100 disabled:opacity-50"
        :disabled="!canAdd"
        @click="emit('add', t('editVideo.textEditor.newText'))"
      >
        <span class="material-symbols-outlined" aria-hidden="true">add</span>{{ t("editVideo.textEditor.add", { time: formatTime(time) }) }}
      </button>
    </div>
    <p v-if="texts.length === 0" class="text-gray-500">{{ t("editVideo.noTexts") }}</p>
    <ol v-else class="flex flex-col gap-2">
      <li v-for="(text, index) in texts" :key="index">
        <fieldset
          data-testid="edit-video-text-item"
          class="flex flex-col gap-2 rounded border px-2 pb-2"
          :class="index === selected ? 'border-blue-500 bg-blue-50' : 'border-gray-200'"
          :aria-current="index === selected ? 'true' : undefined"
          @focusin="emit('select', index)"
        >
          <legend class="px-1 text-gray-600">{{ t("editVideo.textEditor.row", { number: index + 1 }) }}</legend>
          <p v-if="startsAfterEnd(text, length)" class="text-amber-700" data-testid="edit-video-text-after-end">
            {{ t("editVideo.textEditor.afterEnd") }}
          </p>
          <label class="flex flex-col gap-1">
            <span class="text-gray-700">{{ t("editVideo.textEditor.words") }}</span>
            <textarea
              data-testid="edit-video-text-words"
              class="w-full min-w-0 rounded border border-gray-300 px-2 py-1"
              :rows="WORDS_ROWS"
              :maxlength="MAX_TEXT_LENGTH"
              :value="text.text"
              @change="changeWords(index, $event)"
            />
          </label>
          <div class="flex flex-wrap items-end gap-2">
            <label class="flex flex-col gap-1">
              <span class="text-gray-700">{{ t("editVideo.textEditor.start") }}</span>
              <input
                data-testid="edit-video-text-start"
                type="number"
                min="0"
                :max="length"
                :step="TIME_STEP_S"
                class="w-24 rounded border border-gray-300 px-2 py-1 tabular-nums"
                :value="snapTime(text.start)"
                @change="changeStart(index, $event)"
              />
            </label>
            <label class="flex flex-col gap-1">
              <span class="text-gray-700">{{ t("editVideo.textEditor.end") }}</span>
              <input
                data-testid="edit-video-text-end"
                type="number"
                min="0"
                :max="length"
                :step="TIME_STEP_S"
                class="w-24 rounded border border-gray-300 px-2 py-1 tabular-nums"
                :value="snapTime(text.end)"
                @change="changeEnd(index, $event)"
              />
            </label>
            <label class="flex flex-col gap-1">
              <span class="text-gray-700">{{ t("editVideo.textEditor.position") }}</span>
              <select
                data-testid="edit-video-text-position"
                class="rounded border border-gray-300 px-2 py-1"
                :value="text.position"
                @change="changePosition(index, $event)"
              >
                <option v-for="position in TEXT_POSITIONS" :key="position" :value="position">{{ t(`editVideo.positions.${position}`) }}</option>
              </select>
            </label>
            <button
              type="button"
              data-testid="edit-video-text-jump"
              class="inline-flex items-center rounded border border-gray-300 px-2 py-1 hover:bg-gray-100"
              :aria-label="t('editVideo.textEditor.play', { number: index + 1, time: formatTime(text.start) })"
              :title="t('editVideo.jumpTo', { time: formatTime(text.start) })"
              @click="emit('jump', index)"
            >
              <span class="material-symbols-outlined" aria-hidden="true">play_arrow</span>
            </button>
            <button
              type="button"
              data-testid="edit-video-text-move"
              class="inline-flex items-center rounded border border-gray-300 px-2 py-1 hover:bg-gray-100"
              :aria-label="t('editVideo.textEditor.moveHere', { number: index + 1, time: formatTime(time) })"
              :title="t('editVideo.textEditor.moveHere', { number: index + 1, time: formatTime(time) })"
              @click="emit('moveToPlayHead', index)"
            >
              <span class="material-symbols-outlined" aria-hidden="true">schedule</span>
            </button>
            <button
              type="button"
              data-testid="edit-video-text-remove"
              class="inline-flex items-center rounded border border-gray-300 px-2 py-1 hover:bg-gray-100"
              :aria-label="t('editVideo.textEditor.remove', { number: index + 1 })"
              :title="t('editVideo.textEditor.remove', { number: index + 1 })"
              @click="emit('remove', index)"
            >
              <span class="material-symbols-outlined" aria-hidden="true">delete</span>
            </button>
          </div>
        </fieldset>
      </li>
    </ol>
  </section>
</template>
