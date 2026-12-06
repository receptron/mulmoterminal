import { ref } from "vue";
import { CONTEXT_DISPLAYS, type ContextDisplay } from "../components/modelBadge";

// Whether every cell's ctx chip shows how full the context is or how much is left (#3878). One
// choice for all cells, per browser: clicking any chip switches them all.
const STORAGE_KEY = "cellContextChipDisplay";
const DEFAULT_DISPLAY: ContextDisplay = "percent";

const isContextDisplay = (value: unknown): value is ContextDisplay => CONTEXT_DISPLAYS.some((display) => display === value);

// An unset or corrupt value lands on the default.
export function parseContextDisplay(stored: string | null): ContextDisplay {
  return isContextDisplay(stored) ? stored : DEFAULT_DISPLAY;
}

function loadDisplay(): ContextDisplay {
  try {
    return parseContextDisplay(localStorage.getItem(STORAGE_KEY));
  } catch {
    return DEFAULT_DISPLAY;
  }
}

const display = ref<ContextDisplay>(loadDisplay());

export function useContextChipDisplay() {
  function toggleContextDisplay() {
    display.value = display.value === "percent" ? "remaining" : "percent";
    try {
      localStorage.setItem(STORAGE_KEY, display.value);
    } catch {
      // storage blocked: the choice still applies for this page, it just is not remembered
    }
  }
  return { contextDisplay: display, toggleContextDisplay };
}
