// Ending a session that has no terminal here: `reap` does little for it, so what follows an end is done here.
import { tmuxKillSession } from "../infra/process/tmux.js";
import { endDialogsOfOldProcess } from "./activity/dialog-record.js";
import { endLeftovers } from "./activity/turn-leftovers.js";
import { noteJustEnded } from "./just-ended.js";

/** Whether tmux ended it. One it did not end may work on, and is left as it is. */
export function endOrphan(id: string): boolean {
  if (!tmuxKillSession(id)) return false;
  noteJustEnded(id);
  endLeftovers(id);
  endDialogsOfOldProcess(id);
  return true;
}
