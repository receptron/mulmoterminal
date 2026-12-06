import { ref } from "vue";

// How much of the editVideo card shows: the simple level for checking an edit the job made, the detailed one for
// editing it by hand. Per browser, like the board's open-work switch; every card shares it.

export type EditLevel = "simple" | "detailed";

const STORAGE_KEY = "editVideoLevel";
const DEFAULT_LEVEL: EditLevel = "simple";

// Only the exact string "detailed" opens the detailed level, so an unset or corrupt value lands on the default.
function loadLevel(): EditLevel {
  try {
    return localStorage.getItem(STORAGE_KEY) === "detailed" ? "detailed" : DEFAULT_LEVEL;
  } catch {
    return DEFAULT_LEVEL;
  }
}

const level = ref<EditLevel>(loadLevel());

export function useEditLevel() {
  function setLevel(next: EditLevel) {
    level.value = next;
    try {
      localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // storage blocked: the level still applies on this page, it just is not remembered
    }
  }
  const toggleLevel = () => setLevel(level.value === "simple" ? "detailed" : "simple");
  return { level, setLevel, toggleLevel };
}

/** For tests: the level read again from storage, as on a fresh page. */
export const reloadEditLevel = () => {
  level.value = loadLevel();
};
