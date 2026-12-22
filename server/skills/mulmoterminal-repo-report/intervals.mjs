// Arithmetic on [from, to] pairs of epoch milliseconds. Pure.

/** The spans inside [from, to], overlaps joined, and gaps up to `bridge_ms` closed. */
export function unionWithin(spans, from, to, bridge_ms = 0) {
  const clipped = spans
    .map(([start, end]) => [Math.max(start, from), Math.min(end, to)])
    .filter(([start, end]) => end > start)
    .sort((a, b) => a[0] - b[0]);
  return clipped.reduce((joined, [start, end]) => {
    const last = joined.at(-1);
    if (last && start <= last[1] + bridge_ms) last[1] = Math.max(last[1], end);
    else joined.push([start, end]);
    return joined;
  }, []);
}

/** What is left of one span with the holes taken out. */
export const without = ([from, to], holes) =>
  unionWithin(holes, from, to)
    .reduce(
      (left, [start, end]) => {
        const [first] = left.at(-1);
        return [...left.slice(0, -1), [first, start], [end, to]];
      },
      [[from, to]],
    )
    .filter(([start, end]) => end > start);

/** One span in pieces, cut at every edge inside it. */
export function cutAt([from, to], edges) {
  const starts = [...new Set([from, ...edges.filter((at) => at > from && at < to)])].sort((a, b) => a - b);
  return starts.map((start, index) => [start, starts[index + 1] ?? to]);
}

export const totalMs = (spans) => spans.reduce((sum, [from, to]) => sum + (to - from), 0);

/** Nearest-rank percentile; null for an empty list. */
export function percentile(values, fraction) {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(fraction * sorted.length) - 1))];
}

export const median = (values) => percentile(values, 0.5);

const ROUND = 10;
export const round1 = (value) => (value === null ? null : Math.round(value * ROUND) / ROUND);
