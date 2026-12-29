// Which background shells are servers (#4386). Pure.
//
// Measured on Claude Code 2.1.358: the processes of a background shell write to `…/tasks/<id>.output`, and `<id>` is the one the
// Stop hook gives. The `claude` process itself listens on a port, so only what descends from a task's own processes counts.
import { childrenByParent, processTrees } from "../list/session-cpu.js";
import type { ProcessRow } from "../../infra/process/process-list.js";

export interface OpenFile {
  pid: number;
  name: string;
}

export interface ShellVerdicts {
  servers: number;
  /** Known to run and to listen on nothing. */
  work: number;
  /** No process was found for it, so it cannot be told. */
  unknown: number;
}

export interface MachineView {
  outputs: readonly OpenFile[];
  listeners: ReadonlySet<number>;
  processes: readonly Pick<ProcessRow, "pid" | "ppid">[];
}

type Verdict = keyof ShellVerdicts;

const isOutputOf = (id: string, name: string): boolean => id !== "" && name.endsWith(`/tasks/${id}.output`);

export function judgeShells(ids: readonly string[], { outputs, listeners, processes }: MachineView): ShellVerdicts {
  const children = childrenByParent(processes);
  const verdictOf = (id: string): Verdict => {
    const holders = outputs.filter(({ name }) => isOutputOf(id, name)).map(({ pid }) => pid);
    if (holders.length === 0) return "unknown";
    return [...processTrees(holders, children)].some((pid) => listeners.has(pid)) ? "servers" : "work";
  };
  const verdicts = ids.map(verdictOf);
  const count = (verdict: Verdict): number => verdicts.filter((each) => each === verdict).length;
  return { servers: count("servers"), work: count("work"), unknown: count("unknown") };
}
