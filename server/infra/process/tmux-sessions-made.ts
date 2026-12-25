// When our tmux sessions were made: one that is newer than what is known of it holds another program.
import { tmuxAsync, tmuxAvailable, tmuxHeldIfInstalled, tmuxIsPsmux, tmuxSessionIdsFrom } from "./tmux.js";

const MS_PER_SECOND = 1000;

/** When each session was made, in ms and to the second. Null when tmux did not say; none without tmux, and with psmux. */
export async function tmuxSessionsMadeAt(): Promise<Map<string, number> | null> {
  tmuxAvailable();
  if (tmuxIsPsmux()) return new Map();
  const rows = tmuxSessionIdsFrom(await tmuxAsync(["list-sessions", "-F", "#{session_name} #{session_created}"]));
  if (rows === null) return (await tmuxHeldIfInstalled())?.length === 0 ? new Map() : null;
  return new Map(rows.map((row) => row.split(" ")).map(([session = "", madeAt]) => [session, Number(madeAt) * MS_PER_SECOND]));
}
