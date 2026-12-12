// A span of years as a time-series source takes it with a fetch: "2015" or "2015-2024".
const YEAR_RE = /^\d{4}$/;

/** "2015" or "2015-2024", as [from, to]. */
export function parseYears(text: string): [number, number] | null {
  const parts = text.trim().split("-");
  if (parts.length > 2 || !parts.every((part) => YEAR_RE.test(part))) return null;
  const [from, to = from] = parts.map(Number);
  return from !== undefined && to !== undefined && from <= to ? [from, to] : null;
}

export const yearsText = ([from, to]: [number, number]): string => (from === to ? String(from) : [from, to].join("-"));
