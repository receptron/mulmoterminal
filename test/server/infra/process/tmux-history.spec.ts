// @vitest-environment node
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { spawnCapture } from "../../../../server/infra/process/spawnCapture";
import { captureHistory } from "../../../../server/infra/process/tmux-history";

const hasTmux = process.platform !== "win32" && spawnCapture("tmux", ["-V"]).status === 0;

const COLUMNS = 200;
const LINES = 8_000;
const LONG_LINE = "L".repeat(COLUMNS * 2 + 10);
// More than Node lets a child print by default, which is what a full history can be.
const PROGRAM = `const pad = "x".repeat(${COLUMNS - 20}); for (let i = 1; i <= ${LINES}; i++) console.log(i + " " + pad); console.log("${LONG_LINE}"); console.log("END"); setInterval(() => {}, 1000);`;

describe.skipIf(!hasTmux)("captureHistory against a real tmux", () => {
  const dir = hasTmux ? mkdtempSync(path.join(os.tmpdir(), "mt-hist-")) : "";
  const socket = path.join(dir, "s");
  const tmux = (...args: string[]) => spawnCapture("tmux", ["-S", socket, ...args]);

  beforeAll(async () => {
    tmux("-f", "/dev/null", "new-session", "-d", "-s", "keep", "-x", "80", "-y", "10");
    tmux("set", "-g", "history-limit", "20000");
    tmux("new-session", "-d", "-s", "h", "-x", String(COLUMNS), "-y", "10", process.execPath, "-e", PROGRAM);
    await vi.waitFor(() => expect(tmux("capture-pane", "-p", "-t", "=h:").stdout).toContain("END"), { timeout: 10_000, interval: 100 });
  });
  afterAll(() => {
    tmux("kill-server");
    rmSync(dir, { recursive: true, force: true });
  });

  it("returns every line since the first, with a wrapped one put back together", async () => {
    const text = (await captureHistory(["-S", socket], "=h:")) ?? "";
    const lines = text.trimEnd().split("\n");
    expect(text.length).toBeGreaterThan(1024 * 1024);
    expect([lines[0]?.split(" ")[0], lines.length]).toEqual(["1", LINES + 2]);
    expect(lines.slice(-2).map((line) => line.trimEnd())).toEqual([LONG_LINE, "END"]);
  });

  it("answers null for a session tmux does not hold", async () => {
    expect(await captureHistory(["-S", socket], "=gone:")).toBeNull();
  });
});
