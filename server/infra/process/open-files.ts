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
