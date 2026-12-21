// The filter box over a launch form's directory chips: what was typed, whether the box is on show, and
// the chips it leaves. Shared by the local and the remote launch form so the two cannot drift.
import { computed, ref, type Ref } from "vue";
import type { CwdPreset } from "../components/presets";
import { filterPresetChips, PRESET_FILTER_MIN_CHIPS } from "../components/presetFilter";

export function usePresetChipFilter<T extends CwdPreset>(chips: Readonly<Ref<readonly T[]>>) {
  // Only applied while the box is on show: a list that shrank under the minimum has no box to clear a query with.
  const presetQuery = ref("");
  const showPresetFilter = computed(() => chips.value.length >= PRESET_FILTER_MIN_CHIPS);
  const shownChips = computed(() => filterPresetChips(chips.value, showPresetFilter.value ? presetQuery.value : ""));
  // Read on `input` rather than through v-model, which holds the value back until an IME
  // composition ends — the chips should follow each key while typing Japanese too.
  function onPresetFilterInput(event: Event): void {
    if (event.target instanceof HTMLInputElement) presetQuery.value = event.target.value;
  }
  // A non-empty box is emptied and the key stops here, so the launch panel's window-level Escape
  // does not close the panel with it. An empty box lets it through, which closes the panel as before.
  function onPresetFilterEscape(event: KeyboardEvent): void {
    if (event.isComposing || presetQuery.value === "") return;
    event.stopPropagation();
    presetQuery.value = "";
  }
  return { presetQuery, showPresetFilter, shownChips, onPresetFilterInput, onPresetFilterEscape };
}
