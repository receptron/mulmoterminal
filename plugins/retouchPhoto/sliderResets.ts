import type { Ref } from "vue";
import { NEUTRAL_ADJUSTMENTS, type AdjustmentName, type Adjustments } from "./adjustments";
import { isResetKey } from "./cardDisplay";
import { NEUTRAL_GEOMETRY, type Geometry, type GeometryName } from "./geometry";

interface SliderResetOptions {
  adjustments: Ref<Adjustments>;
  geometry: Ref<Geometry>;
  ready: () => boolean;
  markUnsent: () => void;
  /** Keeps the look and records it as one undo step. */
  persist: () => void;
  editGeometry: (next: Partial<Geometry>) => void;
}

/** One slider back to neutral, from a double-click on its name or Delete / Backspace on the slider. */
export function useSliderResets(options: SliderResetOptions) {
  function resetAdjustment(name: AdjustmentName) {
    if (!options.ready() || options.adjustments.value[name] === NEUTRAL_ADJUSTMENTS[name]) return;
    options.adjustments.value = { ...options.adjustments.value, [name]: NEUTRAL_ADJUSTMENTS[name] };
    options.markUnsent();
    options.persist();
  }
  function resetGeometry(name: GeometryName) {
    if (!options.ready() || options.geometry.value[name] === NEUTRAL_GEOMETRY[name]) return;
    options.editGeometry({ [name]: NEUTRAL_GEOMETRY[name] });
  }
  function resetOnKey(event: KeyboardEvent, reset: () => void) {
    if (!isResetKey(event)) return;
    event.preventDefault();
    reset();
  }
  return {
    resetAdjustment,
    resetGeometry,
    resetOnKey,
    adjustmentChanged: (name: AdjustmentName): boolean => options.adjustments.value[name] !== NEUTRAL_ADJUSTMENTS[name],
    geometryChanged: (name: GeometryName): boolean => options.geometry.value[name] !== NEUTRAL_GEOMETRY[name],
  };
}
