// The root processes of our sessions' panes, from what tmux lists.
export const SESSION_PREFIX = "mt-";

/** Parse `#{pane_pid} #{session_name}` rows into pane pid -> our session id. Split out so the
 *  format, which is the one thing that can silently change under us, is asserted by a spec. */
export function parseTmuxPanePids(stdout: string): Map<number, string> {
  const panes = new Map<number, string>();
  for (const line of stdout.split("\n")) {
    const [pid, name] = line.trim().split(/\s+/, 2);
    const numeric = Number(pid);
    if (!Number.isInteger(numeric) || numeric <= 0 || !name?.startsWith(SESSION_PREFIX)) continue;
    panes.set(numeric, name.slice(SESSION_PREFIX.length));
  }
  return panes;
}

/** The panes on the `picked` lines, by session. One that has none there is listed all the same. */
export function panesBySession(stdout: string, picked: string): Map<string, number[]> {
  const bySession = new Map([...parseTmuxPanePids(stdout).values()].map((id): [string, number[]] => [id, []]));
  parseTmuxPanePids(picked).forEach((id, pid) => bySession.get(id)?.push(pid));
  return bySession;
}
