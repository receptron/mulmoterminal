// Runs a converter with a deadline it cannot outlive. A timeout that only signals the child
// (execFile's) neither waits for nor reaches what it started: Homebrew's soffice is a script that
// starts the real binary, and a child ignoring SIGTERM keeps the caller waiting. So the child gets
// a process group of its own (killTree's rule), and the whole group is ended at the deadline and
// again once the child exits, which also sweeps anything it left behind. The answer does not wait
// for either. Never the desktop LibreOffice: that runs in no group of ours.
import { spawn } from "node:child_process";
import { killTree, spawnsOwnGroup } from "../git/kill-tree.js";

const STDERR_LIMIT_CHARS = 4_000;

export interface BoundedRun {
  status: number | null;
  stderr: string;
  timedOut: boolean;
}

export function runBounded(bin: string, args: string[], timeoutMs: number): Promise<BoundedRun> {
  return new Promise((resolve) => {
    const child = spawn(bin, args, { detached: spawnsOwnGroup, windowsHide: true, stdio: ["ignore", "ignore", "pipe"] });
    const stderr: string[] = [];
    child.stderr?.on("data", (chunk: Buffer) => stderr.push(chunk.toString()));
    const finish = (run: Omit<BoundedRun, "stderr">, extra = ""): void => {
      clearTimeout(timer);
      killTree(child);
      resolve({ ...run, stderr: (stderr.join("") + extra).slice(0, STDERR_LIMIT_CHARS) });
    };
    const timer = setTimeout(() => finish({ status: null, timedOut: true }), timeoutMs);
    child.once("error", (err) => finish({ status: null, timedOut: false }, err.message));
    // `exit`, not `close`: a descendant holding stderr open would delay `close` past the child.
    child.once("exit", (code) => finish({ status: code, timedOut: false }));
  });
}
