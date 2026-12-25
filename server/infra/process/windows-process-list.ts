// Every process with its parent and command line on Windows, which has no `ps`. Asked only when one question needs it: each
// listing starts a PowerShell, too much for what polls `listProcessRows`.
import { isRecord } from "../../../common/isRecord.js";
import { runWindowsScript, UNIX_EPOCH_IN_FILETIME_MS } from "./windows-powershell.js";

export interface WindowsProcess {
  pid: number;
  /** 0 when the parent has ended, even if its number is in use again. */
  ppid: number;
  /** Null for a process that this user may not read. */
  command: string | null;
  /** Null where Windows does not say. */
  startedMs: number | null;
}

const TICKS_PER_MS = 10_000;

const LIST_PROCESSES = `$rows = Get-CimInstance Win32_Process | ForEach-Object {
  $started = if ($_.CreationDate) { [math]::Floor($_.CreationDate.ToFileTimeUtc() / ${TICKS_PER_MS}) - ${UNIX_EPOCH_IN_FILETIME_MS} } else { $null }
  [pscustomobject]@{ pid = $_.ProcessId; ppid = $_.ParentProcessId; command = $_.CommandLine; startedMs = $started }
}
ConvertTo-Json -Compress -InputObject @($rows)`;

function listedOf(row: unknown): WindowsProcess[] {
  if (!isRecord(row) || typeof row.pid !== "number" || typeof row.ppid !== "number") return [];
  const command = typeof row.command === "string" ? row.command : null;
  return [{ pid: row.pid, ppid: row.ppid, command, startedMs: typeof row.startedMs === "number" ? row.startedMs : null }];
}

function parsedJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/** Windows keeps the number of a parent that has ended, and gives it to a later process: a parent younger than its child is
 *  such a one. */
export function parseWindowsProcesses(stdout: string): WindowsProcess[] | null {
  const parsed = parsedJson(stdout);
  if (!Array.isArray(parsed)) return null;
  const rows = parsed.flatMap(listedOf);
  const startedMs = new Map(rows.map((row) => [row.pid, row.startedMs]));
  const isYoungerThan = (parent: number, child: WindowsProcess): boolean => (startedMs.get(parent) ?? 0) > (child.startedMs ?? Infinity);
  return rows.map((row) => ({ ...row, ppid: isYoungerThan(row.ppid, row) ? 0 : row.ppid }));
}

export async function listWindowsProcesses(): Promise<WindowsProcess[] | null> {
  const stdout = await runWindowsScript(LIST_PROCESSES);
  return stdout === null ? null : parseWindowsProcesses(stdout);
}
