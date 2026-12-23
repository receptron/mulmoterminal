// @vitest-environment node
// Against the installed node-pty, whose own mark this reads.
import { spawnSync } from "node:child_process";
import { spawn } from "node-pty";
import { describe, expect, it, vi } from "vitest";
import { isTerminalOpen } from "../../../../server/session/pty/terminal-open.js";

const WAIT = { timeout: 10_000 };
// Closes its terminal and lives on.
const LETS_GO = "process.on('SIGHUP', () => {}); [0, 1, 2].forEach((fd) => require('fs').closeSync(fd)); setTimeout(() => {}, 30_000);";
const run = (file: string, args: string[]) => {
  const term = spawn(file, args, { cwd: "/" });
  // As every terminal here is: node-pty does not see one close that nobody reads.
  term.onData(() => undefined);
  return term;
};

describe.skipIf(process.platform === "win32")("isTerminalOpen", () => {
  it("is no longer so once the program has ended", async () => {
    const term = run("/bin/sh", ["-c", "read line"]);
    expect(isTerminalOpen(term)).toBe(true);
    term.write("\r");
    await vi.waitFor(() => expect(isTerminalOpen(term)).toBe(false), WAIT);
  });

  it("is no longer so once the program has let go of its terminal, though it lives on", async () => {
    const term = run(process.execPath, ["-e", LETS_GO]);
    try {
      await vi.waitFor(() => expect(isTerminalOpen(term)).toBe(false), WAIT);
      expect(() => process.kill(term.pid, 0)).not.toThrow();
    } finally {
      process.kill(term.pid, "SIGKILL");
    }
  });
});

it("asks the process alone where node-pty gives no mark", () => {
  expect(isTerminalOpen({ pid: process.pid })).toBe(true);
  expect(isTerminalOpen({ pid: spawnSync(process.execPath, ["-e", ""]).pid })).toBe(false);
});
