// Every process with its parent and command line on Windows, which has no `ps`. Asked only when one question needs it: each
// listing starts a PowerShell, too much for what polls `listProcessRows`.
import path from "node:path";
import { isRecord } from "../../../common/isRecord.js";
import { runWindowsScript, UNIX_EPOCH_IN_FILETIME_MS } from "./windows-powershell.js";

export interface WindowsProcess {
  pid: number;
  /** 0 when the parent has ended, even if its number is in use again. */
  ppid: number;
  /** Without the quotes around its arguments, as `ps` gives it. Null for a process that this user may not read. */
  command: string | null;
  /** The name of its program's file. */
  image: string;
  startedMs: number;
}

/** What the file of each codex program is named by, in any case. */
export const CODEX_IMAGE_PREFIX = "codex";

type Listed = Omit<WindowsProcess, "startedMs"> & { startedMs: number | null };

const TICKS_PER_MS = 10_000;

const LIST_PROCESSES = `$rows = Get-CimInstance Win32_Process | ForEach-Object {
  $started = if ($_.CreationDate) { [math]::Floor($_.CreationDate.ToFileTimeUtc() / ${TICKS_PER_MS}) - ${UNIX_EPOCH_IN_FILETIME_MS} } else { $null }
  [pscustomobject]@{ pid = $_.ProcessId; image = $_.Name; ppid = $_.ParentProcessId; command = $_.CommandLine; startedMs = $started }
}
ConvertTo-Json -Compress -InputObject @($rows)`;

function listedOf(row: unknown): Listed[] {
  if (!isRecord(row) || typeof row.pid !== "number" || typeof row.ppid !== "number") return [];
  const command = typeof row.command === "string" ? row.command.replaceAll('"', "") : null;
  const image = typeof row.image === "string" ? row.image : "";
  return [{ pid: row.pid, ppid: row.ppid, image, command, startedMs: typeof row.startedMs === "number" ? row.startedMs : null }];
}

function parsedJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/** Those of an unknown start and all that may descend from them. */
function undatedTrees(rows: readonly Listed[], mayBeParent: (parent: number, child: Listed) => boolean): Set<number> {
  const undated = new Set(rows.filter((row) => row.startedMs === null).map((row) => row.pid));
  // A set gives what is added while it is walked, too.
  undated.forEach((pid) => rows.filter((row) => row.ppid === pid && mayBeParent(pid, row)).forEach((row) => undated.add(row.pid)));
  return undated;
}

/** Only processes whose descent is certain. Windows keeps the number of a parent that has ended, and gives it to a later
 *  process: a parent younger than its child is such a one. Where a start is unknown that cannot be told, so such a process
 *  is left out with all below it, as one that has gone. */
export function parseWindowsProcesses(stdout: string): WindowsProcess[] | null {
  const parsed = parsedJson(stdout);
  if (!Array.isArray(parsed)) return null;
  const rows = parsed.flatMap(listedOf);
  const startedMs = new Map(rows.map((row) => [row.pid, row.startedMs]));
  const mayBeParent = (parent: number, child: Listed): boolean =>
    startedMs.has(parent) && (startedMs.get(parent) ?? -Infinity) <= (child.startedMs ?? Infinity);
  const undated = undatedTrees(rows, mayBeParent);
  return rows.flatMap((row) =>
    row.startedMs === null || undated.has(row.pid) ? [] : [{ ...row, startedMs: row.startedMs, ppid: mayBeParent(row.ppid, row) ? row.ppid : 0 }],
  );
}

const programName = (file: string): string => path.win32.parse(file).name.toLowerCase();

/** The same with nothing below a codex: what a codex starts, another codex included, is not that codex.
 *  `binary` is what the user has codex started by, which can have another name. */
export function cutBelowCodex(rows: readonly WindowsProcess[], binary: string): WindowsProcess[] {
  const isCodex = (image: string): boolean => image.toLowerCase().startsWith(CODEX_IMAGE_PREFIX) || programName(image) === programName(binary);
  const codexes = new Set(rows.filter((row) => isCodex(row.image)).map((row) => row.pid));
  return rows.map((row) => (codexes.has(row.ppid) ? { ...row, ppid: 0 } : row));
}

/** Null too when one of `roots` is not there any more, or only its number is: whoever named them knew them at `knownAtMs`. */
export async function listWindowsProcesses(roots: readonly number[], knownAtMs: number): Promise<WindowsProcess[] | null> {
  const stdout = await runWindowsScript(LIST_PROCESSES);
  const rows = stdout === null ? null : parseWindowsProcesses(stdout);
  const running = new Set(rows?.filter((row) => row.startedMs <= knownAtMs).map((row) => row.pid));
  return roots.every((pid) => running.has(pid)) ? rows : null;
}
