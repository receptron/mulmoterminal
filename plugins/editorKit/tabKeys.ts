// Which tab the arrow keys move to in a horizontal tab bar, as a tablist is expected to answer:
// Left / Right step and wrap, Home / End go to the ends, anything else stays put.

/** The tab `key` moves to from `current`, or null when the key is not one a tab bar handles. */
export function tabAfterKey<T>(tabs: readonly T[], current: T, key: string): T | null {
  const at = tabs.indexOf(current);
  if (at === -1 || tabs.length === 0) return null;
  const step: Record<string, number> = { ArrowRight: 1, ArrowLeft: -1 };
  if (key in step) return tabs[(at + (step[key] ?? 0) + tabs.length) % tabs.length] ?? null;
  if (key === "Home") return tabs[0] ?? null;
  if (key === "End") return tabs[tabs.length - 1] ?? null;
  return null;
}
