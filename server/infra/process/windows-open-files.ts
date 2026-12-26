// Which codex has a file open on Windows, where there is no lsof. The Restart Manager, which installers ask what to close,
// names the processes that use a file. It answers for a file, not for a process, and does not say who only reads: so only a
// codex counts here, and not this server or an editor that has a conversation open.
import path from "node:path";
import { canonicalPath } from "../fs/canonical-path.js";
import { CODEX_IMAGE_PREFIX } from "./windows-process-list.js";
import { runWindowsScript, UNIX_EPOCH_IN_FILETIME_MS } from "./windows-powershell.js";

const RM_SESSION_KEY_CHARS = 33;
const RM_APP_NAME_CHARS = 256;
const RM_SERVICE_NAME_CHARS = 64;
const ERROR_MORE_DATA = 234;

// C# 5 at most: Windows PowerShell compiles it with the .NET Framework's own compiler.
const HOLDERS_CSHARP = `using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Linq;
using System.Runtime.InteropServices;
using System.Text;
public static class MtHolders {
  const long UnixEpochMs = ${UNIX_EPOCH_IN_FILETIME_MS};
  [StructLayout(LayoutKind.Sequential)]
  struct UniqueProcess { public int Pid; public System.Runtime.InteropServices.ComTypes.FILETIME Started; }
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  struct ProcessInfo {
    public UniqueProcess Process;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = ${RM_APP_NAME_CHARS})] public string AppName;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = ${RM_SERVICE_NAME_CHARS})] public string ServiceName;
    public int AppType; public uint AppStatus; public uint SessionId;
    [MarshalAs(UnmanagedType.Bool)] public bool Restartable;
  }
  [DllImport("rstrtmgr.dll", CharSet = CharSet.Unicode)]
  static extern int RmStartSession(out uint handle, int flags, StringBuilder key);
  [DllImport("rstrtmgr.dll")]
  static extern int RmEndSession(uint handle);
  [DllImport("rstrtmgr.dll", CharSet = CharSet.Unicode)]
  static extern int RmRegisterResources(uint handle, uint fileCount, string[] files, uint appCount, IntPtr apps, uint serviceCount, string[] services);
  [DllImport("rstrtmgr.dll")]
  static extern int RmGetList(uint handle, out uint needed, ref uint count, [In, Out] ProcessInfo[] list, ref uint reasons);

  static void Check(int code, string call) { if (code != 0) throw new Exception(call + " " + code); }

  static bool IsCodex(int pid) {
    try { return Process.GetProcessById(pid).ProcessName.StartsWith("${CODEX_IMAGE_PREFIX}", StringComparison.OrdinalIgnoreCase); }
    catch (ArgumentException) { return false; }
    catch (InvalidOperationException) { return false; }
  }

  static long StartedMs(UniqueProcess one) {
    return (((long)one.Started.dwHighDateTime << 32) | (uint)one.Started.dwLowDateTime) / 10000 - UnixEpochMs;
  }

  static UniqueProcess[] Users(uint handle) {
    uint needed = 16, count, reasons = 0;
    while (true) {
      count = needed;
      var list = new ProcessInfo[count];
      int code = RmGetList(handle, out needed, ref count, list, ref reasons);
      if (code == ${ERROR_MORE_DATA}) continue;
      Check(code, "RmGetList");
      return list.Take((int)count).Select(one => one.Process).ToArray();
    }
  }

  static UniqueProcess[] Codexes(string[] files) {
    uint handle;
    Check(RmStartSession(out handle, 0, new StringBuilder(${RM_SESSION_KEY_CHARS})), "RmStartSession");
    try {
      Check(RmRegisterResources(handle, (uint)files.Length, files, 0, IntPtr.Zero, 0, null), "RmRegisterResources");
      return Users(handle).Where(one => IsCodex(one.Pid)).ToArray();
    } finally { RmEndSession(handle); }
  }

  public static int[] CodexPids(string[] files) { return Codexes(files).Select(one => one.Pid).ToArray(); }

  // Many files are asked about in one question, so the ones in use are narrowed down by halves.
  public static IEnumerable<string> OpenIn(string[] files, HashSet<int> pids, long startedBy) {
    if (files.Length == 0) return files;
    bool[] given = Codexes(files).Select(one => pids.Contains(one.Pid) && StartedMs(one) <= startedBy).ToArray();
    if (!given.Contains(true)) return new string[0];
    if (files.Length > 1) {
      int half = files.Length / 2;
      return OpenIn(files.Take(half).ToArray(), pids, startedBy).Concat(OpenIn(files.Skip(half).ToArray(), pids, startedBy)).ToArray();
    }
    // Which of them only reads is not known, so no answer is given at all: another file must not win by its absence.
    if (given.Contains(false)) throw new InvalidOperationException("open in another codex too");
    return files;
  }
}`;

// The terminator of a here-string has to start its own line.
const LOAD_HOLDERS = `Add-Type -TypeDefinition @'
${HOLDERS_CSHARP}
'@`;

const CODEXES_OF_FILE = `${LOAD_HOLDERS}
[MtHolders]::CodexPids([string[]]$given)`;

// `$given` is the directory, the file filter, the moment, then the processes.
const FILES_OF_PROCESSES = `${LOAD_HOLDERS}
$files = [System.IO.Directory]::GetFiles($given[0], $given[1], 'AllDirectories')
$pids = New-Object 'System.Collections.Generic.HashSet[int]'
$given | Select-Object -Skip 3 | ForEach-Object { [void]$pids.Add([int]$_) }
[MtHolders]::OpenIn($files, $pids, [long]$given[2])`;

const linesOf = (stdout: string): string[] => stdout.split(/\r?\n/).filter((line) => line !== "");

// Whether Windows names who uses a file on a share is not known, and "nobody" would be taken for an answer. A mapped drive
// resolves to its share.
const isOnShare = (target: string): boolean => path.win32.parse(canonicalPath(target)).root.startsWith("\\\\");

/** The codex processes that have the file open, or null when Windows could not be asked. */
export async function windowsCodexesWithOpen(file: string): Promise<number[] | null> {
  if (isOnShare(file)) return null;
  const stdout = await runWindowsScript(CODEXES_OF_FILE, [file]);
  return stdout === null ? null : linesOf(stdout).map(Number);
}

/** The files under `dir` that match `filter` and that a codex among `pids` has open, or null when Windows could not be asked
 *  or another codex has one of them open too. One that started after `startedByMs` only got the number of a process that was listed by then. */
export async function windowsFilesOpenInCodex(pids: readonly number[], startedByMs: number, dir: string, filter: string): Promise<string[] | null> {
  if (isOnShare(dir)) return null;
  const stdout = await runWindowsScript(FILES_OF_PROCESSES, [dir, filter, String(startedByMs), ...pids.map(String)]);
  return stdout === null ? null : linesOf(stdout);
}
