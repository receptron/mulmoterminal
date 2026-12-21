// Ends a psmux session whose server accepts connections and answers nothing (#4187), so the cell
// that asked for it starts again by resuming its conversation. Run only while a cell is admitted:
// every other caller only asks whether a session exists, and must not end one as a side effect.
// Every step that cannot be sure stops without ending anything, which leaves today's behaviour.
import { psmuxPidRecord, psmuxReadVerdict, sameCreationTime, type PsmuxRead } from "./psmuxUnanswering.js";

export interface PsmuxReclaimDeps {
  hasSession(id: string): Promise<boolean>;
  readSessionName(id: string): Promise<PsmuxRead>;
  /** The session's `.pid` file body, or null when it cannot be read. */
  readPidFile(id: string): Promise<string | null>;
  /** The creation FILETIME Windows reports for the pid now, in decimal, or null. */
  processCreationTime(pid: number): Promise<string | null>;
  /** Ends the process and its children; the exit status of the attempt. */
  endProcessTree(pid: number): Promise<number | null>;
  sessionName(id: string): string;
  warn(message: string): void;
}

/** The cell that asked. `authorized` may wait (the wrong-agent guard); `connected` must not, since
 *  it is asked again right before the end, after the identity has been checked. */
export interface PsmuxReclaimCell {
  authorized(): Promise<boolean>;
  connected(): boolean;
}

export type PsmuxReclaimOutcome =
  "absent" | "answering" | "inconclusive" | "no-identity" | "refused" | "replaced" | "identity-mismatch" | "abandoned" | "ended" | "end-failed";

// psmux bounds a read itself; a second one rules out a single lost reply.
export const PSMUX_SILENT_READS_REQUIRED = 2;

/** The cell is asked only for a server about to be ended. Whatever may wait comes BEFORE the identity
 *  check, so nothing slow sits between checking which process this is and ending it. */
export async function reclaimUnansweringPsmuxSession(id: string, deps: PsmuxReclaimDeps, cell: PsmuxReclaimCell): Promise<PsmuxReclaimOutcome> {
  if (!(await deps.hasSession(id))) return "absent";
  const pidFileBefore = await deps.readPidFile(id);
  const heard = await readUntilNotSilent(id, deps, PSMUX_SILENT_READS_REQUIRED);
  if (heard !== "silent")
    return heard === "answered" ? "answering" : reported(deps, id, "inconclusive", "it gave an answer that is neither its name nor silence");
  const record = pidFileBefore === null ? null : psmuxPidRecord(pidFileBefore);
  if (record === null) return reported(deps, id, "no-identity", "its server pid file could not be read");
  if (!cell.connected()) return reported(deps, id, "abandoned", "the cell that asked left before its server was ended");
  if (!(await cell.authorized())) return reported(deps, id, "refused", "the cell that asked is not this session's agent");
  if ((await deps.readPidFile(id)) !== pidFileBefore) return reported(deps, id, "replaced", "its server was replaced while it was being checked");
  if (!sameCreationTime(record.creationTime, await deps.processCreationTime(record.pid))) {
    return reported(deps, id, "identity-mismatch", `pid ${record.pid} is no longer the server psmux recorded`);
  }
  if (!cell.connected()) return reported(deps, id, "abandoned", "the cell that asked left before its server was ended");
  const status = await deps.endProcessTree(record.pid);
  return reported(deps, id, status === 0 ? "ended" : "end-failed", `ending its server (pid ${record.pid}) exited ${status}`);
}

async function readUntilNotSilent(id: string, deps: PsmuxReclaimDeps, remaining: number): Promise<"answered" | "silent" | "unknown"> {
  const verdict = psmuxReadVerdict(await deps.readSessionName(id), deps.sessionName(id));
  if (verdict !== "silent" || remaining <= 1) return verdict;
  return readUntilNotSilent(id, deps, remaining - 1);
}

function reported(deps: PsmuxReclaimDeps, id: string, outcome: PsmuxReclaimOutcome, detail: string): PsmuxReclaimOutcome {
  deps.warn(`[tmux] psmux session ${deps.sessionName(id)} does not answer; ${detail} (${outcome})`);
  return outcome;
}
