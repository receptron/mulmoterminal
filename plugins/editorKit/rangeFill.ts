// How much of a slider's track to colour: from its resting value to where it is now. A slider at
// rest shows an empty track, so the ones that were moved stand out down a long list.

/** CSS custom properties for `.ek-range`: where the coloured part of the track starts and ends,
 *  in percent of the track. `rest` is the value that means "unchanged" (0 for most adjustments,
 *  the minimum for one that only goes up). A range that names no span colours nothing. */
export function rangeFill(value: number, min: number, max: number, rest = 0): Record<string, string> {
  const span = max - min;
  if (!Number.isFinite(value) || !Number.isFinite(span) || span <= 0) return { "--ek-fill-start": "0%", "--ek-fill-end": "0%" };
  const at = (v: number): number => (Math.min(max, Math.max(min, v)) - min) / span;
  const [from, to] = [at(rest), at(value)].sort((a, b) => a - b);
  const percent = (fraction: number): string => `${Math.round(fraction * 10000) / 100}%`;
  return { "--ek-fill-start": percent(from ?? 0), "--ek-fill-end": percent(to ?? 0) };
}
