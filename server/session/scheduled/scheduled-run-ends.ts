// Which scheduled runs still waiting for an outcome have lost their session for good. Asked after a
// sweep: a session evicted after its client died (by this server, or by another server sharing the
// workspace) is gone without `reap`, so nothing else files its run.
//
// Gone means CONFIRMED gone: no live PTY entry here, and tmux answered and does not hold it. A tmux
// that could not be asked (null) files nothing, and neither does a kill tmux refused, since the
// session is still listed: filing either would record a run as failed while it may still be working.

/** The runs in `awaiting` whose session is confirmed gone, given what tmux holds. */
export function scheduledRunsWithSessionGone(awaiting: Iterable<string>, hasLivePty: (id: string) => boolean, heldIds: readonly string[] | null): string[] {
  if (heldIds === null) return [];
  const held = new Set(heldIds);
  return [...awaiting].filter((id) => !hasLivePty(id) && !held.has(id));
}

/** Ask tmux only when some run has no live PTY entry, since asking spawns a process, and decide after
 *  the answer: a run that regained its client, or was filed, while tmux was being asked is not filed. */
export async function findScheduledRunsWithSessionGone(
  awaiting: ReadonlySet<string>,
  hasLivePty: (id: string) => boolean,
  heldIds: () => Promise<readonly string[] | null>,
): Promise<string[]> {
  if ([...awaiting].every(hasLivePty)) return [];
  const held = await heldIds();
  return scheduledRunsWithSessionGone(awaiting, hasLivePty, held);
}
