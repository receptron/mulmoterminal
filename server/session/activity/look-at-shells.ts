// The machine half of background-servers.ts: what the background shells' processes are doing now.
import { listProcessRows } from "../../infra/process/process-list.js";
import { listeningPids, standardOutputs } from "../../infra/process/open-files.js";
import { judgeShells, type ShellVerdicts } from "./background-servers.js";

/** Every shell is `unknown` where the machine cannot be asked (Windows has no lsof). */
export async function lookAtShells(ids: readonly string[]): Promise<ShellVerdicts> {
  if (ids.length === 0) return { servers: 0, work: 0, unknown: 0 };
  const untold = { servers: 0, work: 0, unknown: ids.length };
  if (process.platform === "win32") return untold;
  const [outputs, listeners, processes] = await Promise.all([standardOutputs(), listeningPids(), listProcessRows()]);
  if (outputs === null || listeners === null || processes === null) return untold;
  return judgeShells(ids, { outputs, listeners, processes });
}
