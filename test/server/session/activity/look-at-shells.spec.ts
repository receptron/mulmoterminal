// @vitest-environment node
//
// Real processes, laid out as Claude Code starts a background shell: a shell whose output goes to tasks/<id>.output.
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { spawn, type ChildProcess } from "node:child_process";
import { closeSync, mkdirSync, mkdtempSync, openSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createServer, type Server } from "node:net";
import { lookAtShells } from "../../../../server/session/activity/look-at-shells.js";
import { spawnCapture } from "../../../../server/infra/process/spawnCapture.js";

const hasLsof = process.platform !== "win32" && spawnCapture("lsof", ["-v"]).status === 0;
const UP_WITHIN_MS = 10_000;

describe.skipIf(!hasLsof)("lookAtShells with real processes", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "mt-shells-"));
  const outputOf = (id: string) => path.join(dir, "tasks", `${id}.output`);
  const started: ChildProcess[] = [];
  // The part `claude` plays: a parent of every task that listens itself.
  const parent: Server = createServer();

  const start = (id: string, script: string) => {
    const fd = openSync(outputOf(id), "w");
    // The trailing `true` keeps the shell there, as the wrapper of a real one is.
    started.push(spawn("/bin/sh", ["-c", `"$0" -e "$1"; true`, process.execPath, script], { stdio: ["ignore", fd, fd], detached: true }));
    closeSync(fd);
  };

  beforeAll(async () => {
    mkdirSync(path.join(dir, "tasks"));
    await new Promise<void>((resolve) => parent.listen(0, "127.0.0.1", resolve));
    start("work1", `console.log("up"); setInterval(() => {}, 1000)`);
    start("server1", `require("node:net").createServer().listen(0, "127.0.0.1", () => console.log("up"))`);
    await vi.waitFor(() => expect(["work1", "server1"].map((id) => readFileSync(outputOf(id), "utf8"))).toEqual(["up\n", "up\n"]), UP_WITHIN_MS);
  });

  afterAll(() => {
    started.forEach(({ pid }) => pid !== undefined && process.kill(-pid, "SIGKILL"));
    parent.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it("tells the one that listens from the one that works", async () => {
    expect(await lookAtShells(["server1"])).toEqual({ servers: 1, work: 0, unknown: 0 });
    expect(await lookAtShells(["work1"])).toEqual({ servers: 0, work: 1, unknown: 0 });
    expect(await lookAtShells(["server1", "work1", "never-started"])).toEqual({ servers: 1, work: 1, unknown: 1 });
  });
});

describe("lookAtShells with nothing to look at", () => {
  it("asks the machine nothing", async () => {
    expect(await lookAtShells([])).toEqual({ servers: 0, work: 0, unknown: 0 });
  });
});
