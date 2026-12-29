// The files a set of processes holds open FOR WRITING, from one `lsof` call. `-F an` prints one
// field per line with a one-letter tag: `f` starts a descriptor, `a` is its access (`r`, `w`, `u`
// for read-write, blank for cwd/txt), `n` its name. The parse is pure and pinned.
import { spawnCaptureAsync } from "./spawnCapture.js";

const LSOF_TIMEOUT_MS = 5_000;
const WRITABLE = new Set(["w", "u"]);

export function parseLsofWritableNames(stdout: string): string[] {
  const names: string[] = [];
  let access = "";
  stdout.split("\n").forEach((line) => {
    if (line.startsWith("f")) access = "";
    else if (line.startsWith("a")) access = line.slice(1);
    else if (line.startsWith("n") && line.length > 1 && WRITABLE.has(access)) names.push(line.slice(1));
  });
  return names;
}

/** The pids that `lsof -F pa` lists with a descriptor open for writing. */
export function parseLsofWriters(stdout: string): number[] {
  const writers = new Set<number>();
  let pid = 0;
  stdout.split("\n").forEach((line) => {
    if (line.startsWith("p")) pid = Number(line.slice(1));
    else if (line.startsWith("a") && WRITABLE.has(line.slice(1)) && Number.isInteger(pid) && pid > 0) writers.add(pid);
  });
  return [...writers];
}

/** The processes that have the file open for writing, or null when lsof named none: it exits non-zero alike for a file nobody
 *  has open, one that is gone, and a listing it could not take. */
export async function writersOf(file: string): Promise<number[] | null> {
  const r = await spawnCaptureAsync("lsof", ["-n", "-P", "-w", "-F", "pa", "--", file], { timeoutMs: LSOF_TIMEOUT_MS });
  return r.status === 0 ? parseLsofWriters(r.stdout) : null;
}

/** Every path the pids hold open for writing, or null when lsof could not give a whole answer: not
 *  installed (Windows), timed out, or cut short. A pid that exited before the call also makes lsof
 *  exit non-zero; reading that as "cannot tell" errs toward attributing nothing. */
export async function writableFilesOf(pids: readonly number[]): Promise<string[] | null> {
  if (pids.length === 0) return [];
  const r = await spawnCaptureAsync("lsof", ["-n", "-P", "-w", "-F", "an", "-p", pids.join(",")], { timeoutMs: LSOF_TIMEOUT_MS });
  return r.status === 0 ? parseLsofWritableNames(r.stdout) : null;
}

const LSOF_MAX_BYTES = 16 * 1024 * 1024;

/** The pid and name of every descriptor that `lsof -F pn` lists. */
export function parseLsofNames(stdout: string): { pid: number; name: string }[] {
  const files: { pid: number; name: string }[] = [];
  let pid = 0;
  stdout.split("\n").forEach((line) => {
    if (line.startsWith("p")) pid = Number(line.slice(1));
    else if (line.startsWith("n") && line.length > 1 && Number.isInteger(pid) && pid > 0) files.push({ pid, name: line.slice(1) });
  });
  return files;
}

// Of this user alone: another user's processes are no session's, and lsof cannot read them.
const lsofOfThisUser = (selection: readonly string[], fields: string) =>
  spawnCaptureAsync("lsof", ["-n", "-P", "-w", "-a", "-u", String(process.getuid?.() ?? ""), ...selection, "-F", fields], {
    timeoutMs: LSOF_TIMEOUT_MS,
    maxBytes: LSOF_MAX_BYTES,
  });

/** Where every process of this user sends its standard output and error, or null when lsof could not say. */
export async function standardOutputs(): Promise<{ pid: number; name: string }[] | null> {
  if (process.platform === "win32") return null;
  const r = await lsofOfThisUser(["-d", "1,2"], "pn");
  return r.status === 0 ? parseLsofNames(r.stdout) : null;
}

/** This user's processes that listen on a TCP port, or null when lsof could not say. It exits non-zero alike when it finds none
 *  and when it fails; this server listens itself, so none at all is a failure. */
export async function listeningPids(): Promise<Set<number> | null> {
  if (process.platform === "win32") return null;
  const r = await lsofOfThisUser(["-iTCP", "-sTCP:LISTEN"], "pn");
  return r.status === 0 ? new Set(parseLsofNames(r.stdout).map(({ pid }) => pid)) : null;
}
