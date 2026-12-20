// @vitest-environment node
// Real child processes: the deadline is only worth anything if it holds against a child that
// ignores SIGTERM and one that started a child of its own.
import { describe, it, expect } from "vitest";
import { mkdtempSync, readFileSync, rmSync, existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { PassThrough } from "node:stream";
import { captureStderr, runBounded, STDERR_LIMIT_CHARS } from "../../../server/office/runBounded";

const DEADLINE_MS = 400;
const GONE_WAIT_MS = 5_000;
const node = process.execPath;

const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

async function waitUntilGone(pid: number): Promise<boolean> {
  const deadline = Date.now() + GONE_WAIT_MS;
  while (Date.now() < deadline) {
    if (!alive(pid)) return true;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  return !alive(pid);
}

async function waitForFile(file: string): Promise<string> {
  const deadline = Date.now() + GONE_WAIT_MS;
  while (Date.now() < deadline && !existsSync(file)) await new Promise((resolve) => setTimeout(resolve, 20));
  return readFileSync(file, "utf8");
}

describe("runBounded", () => {
  it("answers the exit status and what the child wrote to stderr", async () => {
    const run = await runBounded(node, ["-e", "process.stderr.write('nope'); process.exit(3)"], 10_000);
    expect(run).toEqual({ status: 3, stderr: "nope", timedOut: false });
  });

  it("keeps only the start of a flood of stderr", async () => {
    const run = await runBounded(node, ["-e", "process.stderr.write('x'.repeat(1_000_000), () => process.exit(1))"], 10_000);
    expect(run.status).toBe(1);
    expect(run.stderr).toHaveLength(4_000);
  });

  it("answers a binary that cannot start instead of throwing", async () => {
    const run = await runBounded(path.join(os.tmpdir(), "no-such-binary-anywhere"), [], 10_000);
    expect(run.status).toBeNull();
    expect(run.timedOut).toBe(false);
    expect(run.stderr).not.toBe("");
  });

  it("answers at the deadline, and kills a child that ignores SIGTERM", async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "bounded-"));
    try {
      const pidFile = path.join(dir, "pid");
      const script = `require('fs').writeFileSync(${JSON.stringify(pidFile)}, String(process.pid)); process.on('SIGTERM', () => {}); setInterval(() => {}, 1000);`;
      const started = Date.now();
      const run = runBounded(node, ["-e", script], DEADLINE_MS);
      const pid = Number(await waitForFile(pidFile));
      expect((await run).timedOut).toBe(true);
      expect(Date.now() - started).toBeLessThan(GONE_WAIT_MS);
      // Gone by the time the answer comes, so the caller's cleanup does not race it.
      expect(alive(pid)).toBe(false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it.skipIf(process.platform === "win32")("kills what the child started, as a launcher script would", async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "bounded-"));
    try {
      const pidFile = path.join(dir, "pid");
      const grandchild = `require('fs').writeFileSync(${JSON.stringify(pidFile)}, String(process.pid)); setInterval(() => {}, 1000);`;
      const launcher = `require('child_process').spawn(process.execPath, ['-e', ${JSON.stringify(grandchild)}], { stdio: 'ignore' }); setInterval(() => {}, 1000);`;
      const run = runBounded(node, ["-e", launcher], DEADLINE_MS);
      const pid = Number(await waitForFile(pidFile));
      expect((await run).timedOut).toBe(true);
      expect(await waitUntilGone(pid)).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it.skipIf(process.platform === "win32")("sweeps what a child left running when it exited on its own", async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "bounded-"));
    try {
      const pidFile = path.join(dir, "pid");
      const grandchild = `require('fs').writeFileSync(${JSON.stringify(pidFile)}, String(process.pid)); setInterval(() => {}, 1000);`;
      const launcher = `require('child_process').spawn(process.execPath, ['-e', ${JSON.stringify(grandchild)}], { stdio: 'ignore' }); setTimeout(() => process.exit(0), 300);`;
      const run = await runBounded(node, ["-e", launcher], 10_000);
      expect(run.status).toBe(0);
      expect(await waitUntilGone(Number(await waitForFile(pidFile)))).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("captureStderr", () => {
  it("holds no more than the limit however much arrives, in pieces of any size", async () => {
    const stderr = new PassThrough();
    const captured = captureStderr({ stderr });
    [10, 3_000, 2_500, 50_000, 1].forEach((size) => stderr.write("y".repeat(size)));
    stderr.end();
    await new Promise((resolve) => stderr.once("end", resolve).resume());
    expect(captured.text()).toBe("y".repeat(STDERR_LIMIT_CHARS));
  });

  it("keeps a character whole when a chunk ends inside it", async () => {
    const stderr = new PassThrough();
    const captured = captureStderr({ stderr });
    const bytes = Buffer.from("変換に失敗");
    stderr.write(bytes.subarray(0, 1));
    stderr.write(bytes.subarray(1, 7));
    stderr.end(bytes.subarray(7));
    await new Promise((resolve) => stderr.once("end", resolve).resume());
    expect(captured.text()).toBe("変換に失敗");
  });
});
