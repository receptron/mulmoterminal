import { computed, ref } from "vue";
import { MISSING_DIR_DEFAULT, sanitizeMissingDir, type MissingDirMode } from "../../common/missingDir";
import { postConfigField } from "./postConfigField";

// What a start in a folder that does not exist does (#4354), hydrated from /api/config.
const current = ref<MissingDirMode>(MISSING_DIR_DEFAULT);

export const missingDirMode = computed(() => current.value);

// Counted at the pick, not at the server's answer: from then on it is the newest word, whatever it was.
let picks = 0;
/** Says, whenever asked later, whether nobody has picked another answer since now. */
export const sinceThisPick = (): (() => boolean) => {
  const before = picks;
  const mode = current.value;
  return () => picks === before && current.value === mode;
};

export const setMissingDirMode = (input: unknown): void => {
  current.value = sanitizeMissingDir(input);
};

/** `explain: false` for the launch form, whose failed save Settings has no business explaining. */
export async function saveMissingDirMode(mode: MissingDirMode, { explain = true } = {}): Promise<boolean> {
  picks++;
  const saved = await postConfigField("missingDir", mode, { explain });
  if (saved.ok) setMissingDirMode(saved.value);
  return saved.ok;
}
