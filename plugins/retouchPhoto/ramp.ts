/** 0 below `edge0`, 1 above `edge1`, a smooth S between. A zero-width edge is a hard step; dividing by it would give NaN on it. */
export const smoothstep = (edge0: number, edge1: number, x: number): number => {
  if (edge1 <= edge0) return x < edge0 ? 0 : 1;
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
};
