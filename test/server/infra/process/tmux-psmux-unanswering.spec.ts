// @vitest-environment node
//
// psmux's has-session passes for a server that accepts a connection and never replies (#4187).
// tmux itself is replaced by a recorder; the server's `.pid` file is real, in a scratch data dir.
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
const world = { psmux: true, alive: true, answer: "" as string, socket: "" };
const calls: { bin: string; args: string[] }[] = [];

vi.mock("../../../../server/infra/process/spawnCapture.js", () => ({
  spawnCapture: (bin: string, args: string[]) => {
    calls.push({ bin, args });
    if (args[0] === "-V") return { status: 0, stdout: world.psmux ? "tmux 3.4.0\npsmux 3.4.0 (20aa1d7)\n" : "tmux 3.4\n", stderr: "" };
    if (bin.endsWith("taskkill.exe")) {
      world.alive = false;
      return { status: 0, stdout: "", stderr: "" };
    }
    world.socket = args[1] ?? "";
    if (args[2] === "has-session") return { status: world.alive ? 0 : 1, stdout: "", stderr: "" };
    if (args[2] === "display-message") return { status: 0, stdout: world.answer, stderr: "" };
    return { status: 0, stdout: "", stderr: "" };
  },
  spawnCaptureAsync: async () => ({ status: 0, stdout: "", stderr: "" }),
}));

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
  expect(tmux.tmuxAvailable()).toBe(true);
  tmux.tmuxHasSession(ID); // learns the -L name the module uses
  calls.splice(0);
  Object.assign(world, { alive: true });
  return tmux;
};
const writePid = (contents: string): void => {
  mkdirSync(scratch.dataDir, { recursive: true });
  writeFileSync(join(scratch.dataDir, `${world.socket}__${NAME}.pid`), contents);
};
const ran = (command: string) => calls.filter((call) => call.args[2] === command);
const taskkills = () => calls.filter((call) => call.bin.endsWith("taskkill.exe"));

describe("tmuxHasSession on psmux", () => {
  it("is alive when the server answers with the session's name, asking once", async () => {
    world.answer = `${NAME}\n`;
    const { tmuxHasSession } = await load();
    expect(tmuxHasSession(ID)).toBe(true);
    expect(ran("display-message")).toHaveLength(1);
    expect(ran("display-message")[0]?.args).toEqual(["-L", world.socket, "display-message", "-p", "-t", `=${NAME}:`, "#{session_name}"]);
    expect(taskkills()).toHaveLength(0);
  });

  it("ends a server that passes has-session but answers nothing, and reports the session gone", async () => {
    const { tmuxHasSession } = await load();
    writePid("4242:133790000000000000");
    expect(tmuxHasSession(ID)).toBe(false);
    expect(ran("display-message")).toHaveLength(2);
    expect(taskkills().map((call) => call.args)).toEqual([["/PID", "4242", "/T", "/F"]]);
    expect(taskkills()[0]?.bin).toMatch(/System32[\\/]taskkill\.exe$/);
  });

  it("ends nothing when the server's pid cannot be read, and answers as has-session does", async () => {
    const { tmuxHasSession } = await load();
    expect(tmuxHasSession(ID)).toBe(true);
    writePid("garbage");
    expect(tmuxHasSession(ID)).toBe(true);
    expect(taskkills()).toHaveLength(0);
  });

  it("asks nothing more when has-session already says the session is gone", async () => {
    const { tmuxHasSession } = await load();
    world.alive = false;
    expect(tmuxHasSession(ID)).toBe(false);
    expect(ran("display-message")).toHaveLength(0);
  });
});

describe("tmuxHasSession on a real tmux", () => {
  it("trusts has-session, as before", async () => {
    world.psmux = false;
    const { tmuxHasSession } = await load();
    writePid("4242:1");
    expect(tmuxHasSession(ID)).toBe(true);
    expect(ran("display-message")).toHaveLength(0);
    expect(taskkills()).toHaveLength(0);
  });
});
