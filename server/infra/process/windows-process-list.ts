// Every process with its parent and command line on Windows, which has no `ps`. Asked only when one question needs it: each
// listing starts a PowerShell, too much for what polls `listProcessRows`.
import { isRecord } from "../../../common/isRecord.js";
import { runWindowsScript, UNIX_EPOCH_IN_FILETIME_MS } from "./windows-powershell.js";

export interface WindowsProcess {
  pid: number;
  /** 0 when the parent has ended, even if its number is in use again, or when nobody can tell. */
  ppid: number;
  /** Without the quotes around its arguments, as `ps` gives it. Null for a process that this user may not read. */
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
  const command = typeof row.command === "string" ? row.command.replaceAll('"', "") : null;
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
 *  such a one, and so is one that is not listed. */
export function parseWindowsProcesses(stdout: string): WindowsProcess[] | null {
  const parsed = parsedJson(stdout);
  if (!Array.isArray(parsed)) return null;
  const rows = parsed.flatMap(listedOf);
  const startedMs = new Map(rows.map((row) => [row.pid, row.startedMs]));
  const isParentOf = (parent: number, child: WindowsProcess): boolean => (startedMs.get(parent) ?? Infinity) <= (child.startedMs ?? -Infinity);
  return rows.map((row) => ({ ...row, ppid: isParentOf(row.ppid, row) ? row.ppid : 0 }));
}

/** Null too when one of `roots` is not there any more, or only its number is: whoever named them knew them at `knownAtMs`. */
export async function listWindowsProcesses(roots: readonly number[], knownAtMs: number): Promise<WindowsProcess[] | null> {
  const stdout = await runWindowsScript(LIST_PROCESSES);
  const rows = stdout === null ? null : parseWindowsProcesses(stdout);
  const running = new Set(rows?.filter((row) => row.startedMs !== null && row.startedMs <= knownAtMs).map((row) => row.pid));
  return roots.every((pid) => running.has(pid)) ? rows : null;
}
