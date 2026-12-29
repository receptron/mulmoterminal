// Ending a session that has no terminal here: `reap` does little for it, so what follows an end is done here.
import { tmuxKill } from "../infra/process/tmux.js";
import { endDialogsOfOldProcess } from "./activity/dialog-record.js";
import { noteTurnHeard } from "./activity/restored-working.js";
import { endLeftovers } from "./activity/turn-leftovers.js";
import { noteJustEnded } from "./just-ended.js";
import { claudeSessionIds } from "./registry.js";

/** Whether this ended it. One that tmux holds no more ended just before. Of any other tmux could not say, and it may work on: it
 *  is left as it is. The answer is to be told truly: the boot sweep deletes the settings file of every session it says it ended,
 *  and a live session's file can hold a provider's API token (CodeRabbit on #1486). */
export function endOrphan(id: string): boolean {
  const kill = tmuxKill(id);
  if (kill !== "unknown") forgetEndedOrphan(id);
  return kill === "ended";
}

/** What follows the end of one that was ended by other means than `endOrphan`. */
export function forgetEndedOrphan(id: string): void {
  noteJustEnded(id);
  noteTurnHeard(id);
  endLeftovers(id);
  endDialogsOfOldProcess(id);
  // Of the claude that was running, as in a reap.
  claudeSessionIds.delete(id);
}
