/** A call that runs `paint` at the next animation frame, however many times it is made before then. */
export function oncePerFrame(paint: () => void): () => void {
  const pending: { frame: number | null } = { frame: null };
  return () => {
    if (pending.frame !== null) return;
    pending.frame = requestAnimationFrame(() => {
      pending.frame = null;
      paint();
    });
  };
}
