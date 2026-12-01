// Colours as the agent writes them: #rgb, #rrggbb or #rrggbbaa. Kept as one spelling, so the
// stored-card guard can compare a value with its normalised form.

const SHORT = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/;
const OPAQUE = /^#[0-9a-f]{6}$/;
const TRANSLUCENT = /^#[0-9a-f]{8}$/;
const OPAQUE_SUFFIX = "ff";

/** The colour in lower-case #rrggbb (or #rrggbbaa when not opaque), or null for anything else. */
export function normalizeColour(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const text = raw.trim().toLowerCase();
  const short = SHORT.exec(text);
  if (short) return `#${short[1]}${short[1]}${short[2]}${short[2]}${short[3]}${short[3]}`;
  if (OPAQUE.test(text)) return text;
  if (!TRANSLUCENT.test(text)) return null;
  return text.endsWith(OPAQUE_SUFFIX) ? text.slice(0, "#rrggbb".length) : text;
}

export const isColour = (value: unknown): value is string => typeof value === "string" && normalizeColour(value) === value;
