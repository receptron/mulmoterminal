// Narrowing the recent-directory chips to what the person typed. Pure: the chips and the query are handed in.
import type { CwdPreset } from "./presets";

/** Below this many chips (the workspace chip counted) they fit in a row or two and a box would only
 *  be in the way. Higher than the resume list's minimum because chips sit several to a line. */
export const PRESET_FILTER_MIN_CHIPS = 8;

/** Lower-cased, with `\` read as `/` so one query reaches a Windows path and a POSIX one alike. */
const normalize = (text: string): string => text.toLowerCase().replaceAll("\\", "/");

const wordsOf = (query: string): string[] => normalize(query).split(/\s+/).filter(Boolean);

/** The chips whose label or path holds EVERY word of the query, in any order, ignoring case. A
 *  blank query keeps the list as it is. */
export function filterPresetChips<T extends CwdPreset>(chips: readonly T[], query: string): T[] {
  const words = wordsOf(query);
  if (words.length === 0) return [...chips];
  return chips.filter((chip) => {
    const haystack = `${normalize(chip.label)}\n${normalize(chip.path)}`;
    return words.every((word) => haystack.includes(word));
  });
}
