import { computed, ref } from "vue";
import { MISSING_DIR_DEFAULT, sanitizeMissingDir, type MissingDirMode } from "../../common/missingDir";
import { postConfigField } from "./postConfigField";

// What a start in a folder that does not exist does (#4354), hydrated from /api/config.
const current = ref<MissingDirMode>(MISSING_DIR_DEFAULT);

export const missingDirMode = computed(() => current.value);

export const setMissingDirMode = (input: unknown): void => {
  current.value = sanitizeMissingDir(input);
};

/** `explain: false` for the launch form, whose failed save Settings has no business explaining. */
export async function saveMissingDirMode(mode: MissingDirMode, { explain = true } = {}): Promise<boolean> {
  const saved = await postConfigField("missingDir", mode, { explain });
  if (saved.ok) setMissingDirMode(saved.value);
  return saved.ok;
}
