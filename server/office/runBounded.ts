// Runs a converter under a deadline. execFile's timeout only signals the child, so it neither
// stops a child ignoring SIGTERM nor reaches what the child started (Homebrew's soffice is a
// script that starts the real binary). Here the child leads a process group of its own; at the
// deadline the whole group is killed outright, and the answer comes once the child has exited,
// or SETTLE_AFTER_KILL_MS later at the latest, so the caller's cleanup does not race it. A child
// that exits on its own has its group killed too, sweeping anything it left behind. Never the
// desktop LibreOffice: that runs in no group of ours. On Windows the tree goes by taskkill.
import { spawn, type ChildProcess } from "node:child_process";
import { killTree, spawnsOwnGroup } from "../git/kill-tree.js";

export const STDERR_LIMIT_CHARS = 4_000;
const SETTLE_AFTER_KILL_MS = 3_000;

export interface BoundedRun {
  status: number | null;
  stderr: string;
  timedOut: boolean;
}

function killGroupNow(child: ChildProcess): void {
  if (!spawnsOwnGroup || child.pid === undefined) return killTree(child);
  try {
    process.kill(-child.pid, "SIGKILL");
  } catch {
    // ESRCH: every process in the group has already gone.
  }
}

// Keeps the first STDERR_LIMIT_CHARS and drains the rest, so a noisy converter costs no memory.
export function captureStderr(child: Pick<ChildProcess, "stderr">): { text: () => string } {
  const kept: string[] = [];
  const size = { chars: 0 };
  child.stderr?.on("data", (chunk: Buffer) => {
    if (size.chars >= STDERR_LIMIT_CHARS) return;
    const piece = chunk.toString().slice(0, STDERR_LIMIT_CHARS - size.chars);
    kept.push(piece);
    size.chars += piece.length;
  });
  return { text: () => kept.join("") };
}

export function runBounded(bin: string, args: string[], timeoutMs: number): Promise<BoundedRun> {
  return new Promise((resolve) => {
    const child = spawn(bin, args, { detached: spawnsOwnGroup, windowsHide: true, stdio: ["ignore", "ignore", "pipe"] });
    const stderr = captureStderr(child);
    const state = { settled: false, timedOut: false };
    const timers: NodeJS.Timeout[] = [];
    const settle = (status: number | null, extra = ""): void => {
      if (state.settled) return;
      state.settled = true;
      timers.forEach(clearTimeout);
      child.stderr?.destroy();
      resolve({ status, timedOut: state.timedOut, stderr: (stderr.text() + extra).slice(0, STDERR_LIMIT_CHARS) });
    };
    const onDeadline = (): void => {
      state.timedOut = true;
      killGroupNow(child);
      timers.push(setTimeout(() => settle(null), SETTLE_AFTER_KILL_MS));
    };
    timers.push(setTimeout(onDeadline, timeoutMs));
    child.once("error", (err) => settle(null, err.message));
    child.once("exit", (code) => {
      killGroupNow(child);
      settle(state.timedOut ? null : code);
    });
  });
}
