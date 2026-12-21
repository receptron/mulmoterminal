// @vitest-environment node
//
// The wiring of the psmux reclaim (#4187): which commands it runs, by which paths, and when it runs
// none. tmux, PowerShell and taskkill are replaced by a recorder; the server's `.pid` file is real,
// in a scratch data dir.
import { describe, it, expect, vi, afterAll, beforeEach } from "vitest";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const scratch = await vi.hoisted(async () => {
  const { mkdtempSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const home = mkdtempSync(join(tmpdir(), "mt-psmuxstale-"));
  process.env.HOME = home;
  process.env.USERPROFILE = home;
  process.env.PSMUX_DATA_DIR = join(home, "psmux-data");
  return { home, dataDir: join(home, "psmux-data") };
});

const ID = "e0236bf0-51de-495a-8a7c-17f702ffd4df";
const NAME = `mt-${ID}`;
const CREATED = "133790000000000000";
const world = { psmux: true, alive: true, answer: "" };
const calls: { bin: string; args: string[]; timeoutMs?: number | undefined }[] = [];

vi.mock("../../../../server/infra/process/spawnCapture.js", () => ({
  spawnCapture: (bin: string, args: string[]) => {
    calls.push({ bin, args });
    if (args[0] === "-V") return { status: 0, stdout: world.psmux ? "tmux 3.4.0\npsmux 3.4.0 (20aa1d7)\n" : "tmux 3.4\n", stderr: "" };
    if (args[2] === "has-session") return { status: world.alive ? 0 : 1, stdout: "", stderr: "" };
    return { status: 0, stdout: "", stderr: "" };
  },
  spawnCaptureAsync: async (bin: string, args: string[], options: { timeoutMs?: number } = {}) => {
    calls.push({ bin, args, timeoutMs: options.timeoutMs });
    if (bin.endsWith("powershell.exe")) return { status: 0, stdout: `${CREATED}\r\n`, stderr: "" };
    if (bin.endsWith("taskkill.exe")) {
      world.alive = false;
      return { status: 0, stdout: "", stderr: "" };
    }
    if (args[2] === "has-session") return { status: world.alive ? 0 : 1, stdout: "", stderr: "" };
    if (args[2] === "display-message") return { status: 0, stdout: world.answer, stderr: "" };
    return { status: 0, stdout: "", stderr: "" };
  },
}));

const { HOME_SCOPE_SUFFIX } = await import("../../../../server/config/env.js");
const SOCKET = `mulmoterminal${HOME_SCOPE_SUFFIX}`;

afterAll(() => rmSync(scratch.home, { recursive: true, force: true }));
beforeEach(() => {
  calls.splice(0);
  Object.assign(world, { psmux: true, alive: true, answer: "" });
  rmSync(scratch.dataDir, { recursive: true, force: true });
  vi.resetModules();
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
});

const load = async () => {
  const tmux = await import("../../../../server/infra/process/tmux.js");
  tmux.tmuxAvailable();
  calls.splice(0);
  return tmux;
};
const writePid = (contents: string): void => {
  mkdirSync(scratch.dataDir, { recursive: true });
  writeFileSync(join(scratch.dataDir, `${SOCKET}__${NAME}.pid`), contents);
};
const reads = () => calls.filter((call) => call.args[2] === "display-message");
const byTool = (tool: string) => calls.filter((call) => call.bin.endsWith(tool));

describe("tmuxReclaimUnansweringSession on psmux", () => {
  it("reads the session's name once from an answering server, and ends nothing", async () => {
    world.answer = `${NAME}\n`;
    const { tmuxReclaimUnansweringSession } = await load();
    expect(await tmuxReclaimUnansweringSession(ID)).toBe("answering");
    expect(reads().map((call) => call.args)).toEqual([["-L", SOCKET, "display-message", "-p", "-t", `=${NAME}:`, "#{session_name}"]]);
    expect(reads()[0]?.timeoutMs).toBe(10_000);
    expect(byTool("taskkill.exe")).toHaveLength(0);
  });

  it("checks the recorded identity, then ends a silent server by absolute paths", async () => {
    writePid(`4242:${CREATED}`);
    const { tmuxReclaimUnansweringSession, tmuxHasSession } = await load();
    expect(await tmuxReclaimUnansweringSession(ID)).toBe("ended");
    const [powershell] = byTool("powershell.exe");
    expect(powershell?.bin).toMatch(/^[A-Za-z]:\\.*\\System32\\WindowsPowerShell\\v1\.0\\powershell\.exe$/);
    expect(powershell?.args).toEqual(["-NoProfile", "-NonInteractive", "-Command", "(Get-Process -Id 4242).StartTime.ToFileTimeUtc()"]);
    expect(byTool("taskkill.exe").map((call) => [call.bin, call.args])).toEqual([
      [expect.stringMatching(/^[A-Za-z]:\\.*\\System32\\taskkill\.exe$/), ["/PID", "4242", "/T", "/F"]],
    ]);
    expect([...byTool("powershell.exe"), ...byTool("taskkill.exe")].map((call) => call.timeoutMs)).toEqual([10_000, 10_000]);
    expect(tmuxHasSession(ID)).toBe(false);
  });

  it("shares one attempt between connections that arrive together", async () => {
    writePid(`4242:${CREATED}`);
    const { tmuxReclaimUnansweringSession } = await load();
    expect(await Promise.all([tmuxReclaimUnansweringSession(ID), tmuxReclaimUnansweringSession(ID)])).toEqual(["ended", "ended"]);
    expect(byTool("taskkill.exe")).toHaveLength(1);
  });

  it("runs nothing for an id that is not a session id", async () => {
    const { tmuxReclaimUnansweringSession } = await load();
    expect(await tmuxReclaimUnansweringSession("x/../../other")).toBe("skipped");
    expect(calls).toHaveLength(0);
  });

  it("keeps tmuxHasSession a plain question that probes nothing", async () => {
    const { tmuxHasSession } = await load();
    expect(tmuxHasSession(ID)).toBe(true);
    expect(calls.map((call) => call.args[2])).toEqual(["has-session"]);
  });
});

describe("tmuxReclaimUnansweringSession on a real tmux", () => {
  it("runs nothing", async () => {
    world.psmux = false;
    writePid(`4242:${CREATED}`);
    const { tmuxReclaimUnansweringSession } = await load();
    expect(await tmuxReclaimUnansweringSession(ID)).toBe("skipped");
    expect(calls).toHaveLength(0);
  });
});
