// What a hook body says about work running behind the main turn (#3977). Pure.
//
// Measured on Claude Code 2.1.345 (plans/feat-3977-background-work.md): a Stop carries
// `background_tasks`, one entry per background shell or agent with `status: "running"`, and every
// completion starts a new main turn whose Stop carries the shrunken list.
import { isRecord } from "../../../common/isRecord.js";

const RUNNING = "running";
const SHELL = "shell";

const ARTIFACT_WATCH_PREFIX = "live updates for artifact ";

// A comment watch on a claude.ai artifact stays listed for as long as the session watches, with no
// result to wait for. All three are needed: a Monitor tool's wait is a `monitor` too, and one on a
// WebSocket may have no command either. The text after the prefix varies with how the watch began.
const isArtifactWatch = (task: Record<string, unknown>): boolean =>
  task.type === "monitor" && task.command === undefined && typeof task.description === "string" && task.description.startsWith(ARTIFACT_WATCH_PREFIX);

export interface RunningTasks {
  /** The ids of the background shells, "" for one that gives none: any of them may be a server, which never ends. */
  shells: readonly string[];
  /** How many others run (subagents, monitors): always work that ends. */
  others: number;
}

/** The listed tasks that are running work or servers, or undefined when the body has no list (an older
 *  Claude Code, another agent) — which must leave the state as it was rather than clear it. An
 *  entry with any other status is not counted, so a status we do not know reads as today's idle. */
export function runningTasksOf(value: unknown): RunningTasks | undefined {
  if (!Array.isArray(value)) return undefined;
  const running = value.filter(isRecord).filter((task) => task.status === RUNNING && !isArtifactWatch(task));
  const shells = running.flatMap(({ type, id }) => (type === SHELL ? [typeof id === "string" ? id : ""] : []));
  return { shells, others: running.length - shells.length };
}

export const NO_TASKS: RunningTasks = { shells: [], others: 0 };

export const countOf = (tasks: RunningTasks | undefined): number | undefined => tasks && tasks.shells.length + tasks.others;

/** What Claude Code calls the end of a subagent. */
export const SUBAGENT_STOP_EVENT = "SubagentStop";

const ENDS_TURN: ReadonlySet<unknown> = new Set(["Stop", "StopFailure"]);

/** Whether a hook ends the turn of the agent that fired it. */
export const endsTurn = (event: unknown): boolean => ENDS_TURN.has(event);

/** The subagent a hook was fired inside: only those carry `agent_id`, so undefined is the main agent. */
export const subagentIdOf = (agentId: unknown): string | undefined => (typeof agentId === "string" && agentId !== "" ? agentId : undefined);

/** Whether a hook was fired inside a subagent. A background agent's tool calls arrive after the main
 *  turn's Stop and are not the main turn working. */
export const firedBySubagent = (agentId: unknown): boolean => subagentIdOf(agentId) !== undefined;
