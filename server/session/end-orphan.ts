// Ending a session that has no terminal here: `reap` does nothing for it, so what follows an end is done here.
import { tmuxKillSession } from "../infra/process/tmux.js";
import { noteJustEnded } from "./just-ended.js";

/** Whether tmux ended it. */
export function endOrphan(id: string): boolean {
  const wasEnded = tmuxKillSession(id);
  if (wasEnded) noteJustEnded(id);
  return wasEnded;
}
