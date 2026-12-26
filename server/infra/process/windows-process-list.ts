// Every process with its parent and command line on Windows, which has no `ps`. Asked only when one question needs it: each
// listing starts a PowerShell, too much for what polls `listProcessRows`.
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

type Listed = Omit<WindowsProcess, "startedMs"> & { startedMs: number | null };

/** What the file of each codex program is named by, in any case. */
export const CODEX_IMAGE_PREFIX = "codex";
export const isCodexImage = (image: string): boolean => image.toLowerCase().startsWith(CODEX_IMAGE_PREFIX);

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
export function parseWindowsProcesses(stdout: string): { running: WindowsProcess[]; uncertain: ReadonlySet<number> } | null {
  const parsed = parsedJson(stdout);
  if (!Array.isArray(parsed)) return null;
  const rows = parsed.flatMap(listedOf);
  const startedMs = new Map(rows.map((row) => [row.pid, row.startedMs]));
  const mayBeParent = (parent: number, child: Listed): boolean =>
    startedMs.has(parent) && (startedMs.get(parent) ?? -Infinity) <= (child.startedMs ?? Infinity);
  const undated = undatedTrees(rows, mayBeParent);
  const running = rows.flatMap((row) =>
    row.startedMs === null || undated.has(row.pid) ? [] : [{ ...row, startedMs: row.startedMs, ppid: mayBeParent(row.ppid, row) ? row.ppid : 0 }],
  );
  return { running, uncertain: undated };
}

// What stands between a pane and its codex: cmd for a batch file, and node for the script that npm installs.
const LAUNCHER_IMAGES: ReadonlySet<string> = new Set(["cmd.exe", "node.exe"]);

/** The same with nothing below a program other than those. What an agent starts, another codex included, is not that agent,
 *  and an agent can have any name. A codex that is started in another way is not found below its pane at all, on purpose. */
export function cutBelowAgents(rows: readonly WindowsProcess[]): WindowsProcess[] {
  const launchers = new Set(rows.filter((row) => LAUNCHER_IMAGES.has(row.image.toLowerCase())).map((row) => row.pid));
  return rows.map((row) => (launchers.has(row.ppid) ? row : { ...row, ppid: 0 }));
}

/** The processes, "ended" when none of `roots` runs any more, or null when nobody can say. Whoever named the roots knew them at
 *  `knownAtMs`: a later process only has the number of one. */
export async function listWindowsProcesses(roots: readonly number[], knownAtMs: number): Promise<WindowsProcess[] | "ended" | null> {
  if (roots.length === 0) return "ended";
  const stdout = await runWindowsScript(LIST_PROCESSES);
  const listed = stdout === null ? null : parseWindowsProcesses(stdout);
  if (listed === null || roots.some((pid) => listed.uncertain.has(pid))) return null;
  const known = new Set(listed.running.filter((row) => row.startedMs <= knownAtMs).map((row) => row.pid));
  if (roots.every((pid) => known.has(pid))) return listed.running;
  return roots.some((pid) => known.has(pid)) ? null : "ended";
}
