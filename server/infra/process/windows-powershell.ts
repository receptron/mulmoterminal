import path from "node:path";
import { psSingleQuoted } from "../../files/ps-quote.js";
import { PS_UTF8_STDOUT } from "../../files/win-powershell-utf8.js";
import { spawnCaptureAsync } from "./spawnCapture.js";

/** By absolute path, so nothing on PATH can stand in for a system tool. */
export const windowsSystemTool = (...segments: string[]): string => path.win32.join(process.env.SystemRoot ?? "C:\\Windows", "System32", ...segments);

/** 1970 in the time that Windows counts from 1601. */
export const UNIX_EPOCH_IN_FILETIME_MS = 11_644_473_600_000;

export const WINDOWS_POWERSHELL_SEGMENTS: readonly string[] = ["WindowsPowerShell", "v1.0", "powershell.exe"];

// Starting PowerShell alone can take seconds on a busy machine, and a script that compiles C# takes longer.
const SCRIPT_TIMEOUT_MS = 30_000;
const SCRIPT_MAX_BYTES = 16 * 1024 * 1024;

/** What the script printed, or null when it failed: any error in it ends it. `$given` is bound to `values`. */
export async function runWindowsScript(script: string, values: readonly string[] = []): Promise<string | null> {
  const given = `$given = @(${values.map(psSingleQuoted).join(", ")})`;
  const command = [PS_UTF8_STDOUT, "$ErrorActionPreference = 'Stop'", given, script].join("\n");
  const run = await spawnCaptureAsync(windowsSystemTool(...WINDOWS_POWERSHELL_SEGMENTS), ["-NoProfile", "-NonInteractive", "-Command", command], {
    timeoutMs: SCRIPT_TIMEOUT_MS,
    maxBytes: SCRIPT_MAX_BYTES,
  });
  return run.status === 0 ? run.stdout : null;
}
