// The processes a session's agent runs under, for telling its files from those of another agent in the same directory.
import type { PtyEntry } from "../../types.js";

export type OwnTerminal = Pick<PtyEntry, "tmux"> & { term: Pick<PtyEntry["term"], "pid"> };
export type PanePids = (ofAgents: boolean) => Promise<Map<string, number[]> | null>;

// A session from before the exit recorder has no pane marked as its agent's.
export async function agentRoots(sessionId: string, terminal: OwnTerminal, panePids: PanePids): Promise<number[] | undefined> {
  if (!terminal.tmux) return [terminal.term.pid];
  return (await panePids(true))?.get(sessionId) ?? (await panePids(false))?.get(sessionId);
}
