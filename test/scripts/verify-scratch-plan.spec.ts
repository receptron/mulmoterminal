// @vitest-environment node
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it, expect } from "vitest";
import { homeScopeSuffix } from "../../server/config/home-scope.js";
import {
  DROPPED_ENV_VARS,
  firstLauncherRecord,
  groupToSignal,
  isClientBuildStale,
  isSupportedPlatform,
  launcherArgs,
  launcherMatches,
  scratchServerEnv,
  scratchServerPid,
  scratchSocketPath,
  socketStopDecision,
  tmuxCleanupDecision,
  tmuxSocketDirFor,
  type LauncherRecord,
  type ProcessFacts,
  type ScratchPaths,
} from "../../scripts/verify-scratch-plan.js";

const ACCOUNT_HOME = "/Users/someone";
const SOCKET_DIR = "/private/tmp/tmux-501";
const paths: ScratchPaths = { scratchHome: "/private/tmp/verify-home", accountHome: ACCOUNT_HOME, tmuxSocketDir: SOCKET_DIR };
const scratchSocket = path.posix.join(SOCKET_DIR, `mulmoterminal${homeScopeSuffix(paths.scratchHome, ACCOUNT_HOME)}`);

describe("scratchSocketPath", () => {
  it("is the name the server derives for that HOME, in the tmux socket directory", () => {
    expect(scratchSocketPath(paths)).toBe(scratchSocket);
    expect(path.posix.basename(scratchSocket)).toMatch(/^mulmoterminal-[0-9a-f]{16}$/);
  });

  it("is null for the account's own home, whose server is the live one", () => {
    expect(scratchSocketPath({ ...paths, scratchHome: ACCOUNT_HOME })).toBeNull();
    expect(scratchSocketPath({ ...paths, scratchHome: `${ACCOUNT_HOME}/` })).toBeNull();
  });

  it("differs between two scratch homes", () => {
    expect(scratchSocketPath({ ...paths, scratchHome: "/private/tmp/other-home" })).not.toBe(scratchSocket);
  });
});

describe("socketStopDecision", () => {
  it("allows exactly the computed scratch socket", () => {
    expect(socketStopDecision(scratchSocket, paths)).toEqual({ ok: true });
  });

  it.each([
    ["the live server's socket", path.posix.join(SOCKET_DIR, "mulmoterminal")],
    ["the default tmux socket", path.posix.join(SOCKET_DIR, "default")],
    ["another scratch home's socket", scratchSocketPath({ ...paths, scratchHome: "/private/tmp/other-home" }) ?? ""],
    ["the right name in another directory", path.posix.join("/tmp/elsewhere", path.posix.basename(scratchSocket))],
    ["a bare -L name", path.posix.basename(scratchSocket)],
    ["an empty path", ""],
  ])("refuses %s", (_label, socketPath) => {
    expect(socketStopDecision(socketPath, paths).ok).toBe(false);
  });

  it("refuses everything when the scratch HOME is the account's own", () => {
    const live = { ...paths, scratchHome: ACCOUNT_HOME };
    expect(socketStopDecision(path.posix.join(SOCKET_DIR, "mulmoterminal"), live).ok).toBe(false);
  });
});

describe("tmuxSocketDirFor", () => {
  it("is tmux-<uid> under the real temp directory", () => {
    expect(tmuxSocketDirFor("/private/tmp", 501)).toBe("/private/tmp/tmux-501");
  });
});

describe("launcherMatches", () => {
  const CHECKOUT = "/work/mulmoterminal";
  const HOME = "/private/tmp/verify-home";
  const identity = { logPath: `${HOME}/server.log`, launcherScript: path.join(CHECKOUT, "bin", "mulmoterminal.js"), launcherTitle: "mulmoterminal :47411" };
  const command = ["/usr/bin/node", ...launcherArgs(CHECKOUT, 47411, `${HOME}/work`)].join(" ");
  const recorded: LauncherRecord = { pid: 900, startedAt: "Sat Nov 28 09:02:45 2026", command };
  const observed: ProcessFacts = { pid: 900, pgid: 900, startedAt: recorded.startedAt, command, stdoutPath: `${HOME}/server.log` };

  it("matches the recorded launcher, before and after it renames itself", () => {
    expect(launcherMatches(recorded, observed, identity)).toBe(true);
    expect(launcherMatches(recorded, { ...observed, command: "mulmoterminal :47411" }, identity)).toBe(true);
  });

  it.each([
    ["no such process", null],
    ["a reused pid, started later", { ...observed, startedAt: "Sat Nov 28 10:00:00 2026" }],
    ["a different command at that pid", { ...observed, command: "/usr/bin/vim notes.md" }],
    ["this checkout's launcher on another port", { ...observed, command: ["/usr/bin/node", ...launcherArgs(CHECKOUT, 47412, `${HOME}/work`)].join(" ") }],
    ["a launcher titled for another port", { ...observed, command: "mulmoterminal :47412" }],
    ["another pid", { ...observed, pid: 901 }],
    ["a process writing elsewhere (the live launcher writes to its terminal)", { ...observed, stdoutPath: "/dev/ttys003" }],
    ["a process whose stdout cannot be read", { ...observed, stdoutPath: null }],
  ])("refuses %s", (_label, facts) => {
    expect(launcherMatches(recorded, facts, identity)).toBe(false);
  });

  it("refuses the live server's launcher, even from a record forged to name it", () => {
    const live: ProcessFacts = { pid: 77, pgid: 77, startedAt: "Fri Nov 27 08:00:00 2026", command: "mulmoterminal :34567", stdoutPath: "/dev/ttys003" };
    const forged: LauncherRecord = { pid: 77, startedAt: live.startedAt, command };
    expect(launcherMatches(forged, live, { ...identity, launcherTitle: "mulmoterminal :34567" })).toBe(false);
  });

  it("refuses a record naming another checkout's launcher", () => {
    const elsewhere = ["/usr/bin/node", ...launcherArgs("/other/checkout", 47411, `${HOME}/work`)].join(" ");
    expect(launcherMatches({ ...recorded, command: elsewhere }, { ...observed, command: elsewhere }, identity)).toBe(false);
  });
});

describe("firstLauncherRecord", () => {
  const PORT = 47411;
  const TITLE = `mulmoterminal :${PORT}`;
  const args = launcherArgs("/work/mulmoterminal", PORT, "/private/tmp/verify-home/work");
  const spawned = { execPath: "/usr/bin/node", args, port: PORT };
  const spawnedCommand = ["/usr/bin/node", ...args].join(" ");
  // What `ps` prints need not be the spawned command word for word.
  const asPsShowsIt = ["node", ...args].join(" ");
  const identity = { logPath: "/private/tmp/verify-home/server.log", launcherScript: args[0], launcherTitle: TITLE };
  const PARENT = seen("/usr/bin/node --import tsx scripts/verify-scratch.ts start --port 47411");

  function seen(command: string): ProcessFacts {
    return { pid: 900, pgid: 900, startedAt: "Sat Nov 28 09:02:45 2026", command, stdoutPath: "/private/tmp/verify-home/server.log" };
  }
  /** One look per entry of `looks`, then no time left; the child exits after `exitsAfter` looks. */
  const recordAfter = (looks: (ProcessFacts | null)[], exitsAfter = Infinity) => {
    let taken = 0;
    return firstLauncherRecord(spawned, { look: () => looks[taken++], hasExited: () => taken >= exitsAfter, wait: async () => taken < looks.length });
  };

  it("keeps what ps shows of the launcher, which it matches before and after the rename", async () => {
    const record = await recordAfter([null, PARENT, seen(asPsShowsIt)]);
    expect(record).toEqual({ pid: 900, startedAt: "Sat Nov 28 09:02:45 2026", command: asPsShowsIt });
    expect([asPsShowsIt, TITLE].map((command) => record && launcherMatches(record, seen(command), identity))).toEqual([true, true]);
  });

  it("records a launcher first seen after the rename, still tied to the checkout that spawned it", async () => {
    const record = await recordAfter([seen(TITLE)]);
    expect(record).toEqual({ pid: 900, startedAt: "Sat Nov 28 09:02:45 2026", command: spawnedCommand });
    const elsewhere = { ...identity, launcherScript: "/other/checkout/bin/mulmoterminal.js" };
    expect([identity, elsewhere].map((each) => record && launcherMatches(record, seen(TITLE), each))).toEqual([true, false]);
  });

  it("looks no more once the child has exited, when the pid can be another checkout's launcher", async () => {
    expect(await recordAfter([PARENT, seen(TITLE)], 1)).toBeNull();
    expect(await recordAfter([seen(TITLE)], 0)).toBeNull();
  });

  it.each([
    ["no such process", null],
    ["the parent's command line, before the exec", PARENT],
    ["a launcher titled for another port", seen("mulmoterminal :47412")],
    ["a launcher titled without a port", seen("mulmoterminal")],
  ])("records nothing when all it sees is %s", async (_label, facts) => {
    expect(await recordAfter([facts, facts])).toBeNull();
  });
});

describe("scratchServerPid", () => {
  const HOME = "/private/tmp/verify-home";
  const facts = new Map<number, ProcessFacts>([
    [1001, { pid: 1001, pgid: 900, startedAt: "t", command: "mulmoterminal :47411", stdoutPath: `${HOME}/server.log` }],
    [1002, { pid: 1002, pgid: 777, startedAt: "t", command: "mulmoterminal :47411", stdoutPath: `${HOME}/server.log` }],
    [1004, { pid: 1004, pgid: 900, startedAt: "t", command: "mulmoterminal :47411", stdoutPath: "/private/tmp/other-home/server.log" }],
  ]);
  const factsOf = (pid: number): ProcessFacts | null => facts.get(pid) ?? null;

  it("is the entry on the recorded port whose process is in the launcher's group, writing to the scratch log", () => {
    expect(scratchServerPid([{ pid: 1001, port: 47411 }], 47411, factsOf, 900, `${HOME}/server.log`)).toBe(1001);
  });

  it.each([
    ["another port", [{ pid: 1001, port: 47412 }]],
    ["another process group", [{ pid: 1002, port: 47411 }]],
    ["a process writing to another scratch log", [{ pid: 1004, port: 47411 }]],
    ["a pid that is gone", [{ pid: 1003, port: 47411 }]],
    ["no port recorded", [{ pid: 1001, port: null }]],
    ["no entries", []],
  ])("is null for %s", (_label, entries) => {
    expect(scratchServerPid(entries, 47411, factsOf, 900, `${HOME}/server.log`)).toBeNull();
  });
});

describe("groupToSignal", () => {
  it("is the launcher's group when the launcher or its server is identified", () => {
    expect(groupToSignal(true, null, 900)).toBe(900);
    expect(groupToSignal(false, 1001, 900)).toBe(900);
  });

  it("is null when neither is identified", () => {
    expect(groupToSignal(false, null, 900)).toBeNull();
  });
});

describe("tmuxCleanupDecision", () => {
  it("stops tmux only once nothing answers", () => {
    expect(tmuxCleanupDecision(false)).toEqual({ ok: true });
    expect(tmuxCleanupDecision(true).ok).toBe(false);
  });
});

describe("isSupportedPlatform", () => {
  it("accepts macOS and Linux and refuses the rest", () => {
    expect(isSupportedPlatform("darwin")).toBe(true);
    expect(isSupportedPlatform("linux")).toBe(true);
    expect(isSupportedPlatform("win32")).toBe(false);
  });
});

describe("isClientBuildStale", () => {
  it("is stale when there is no build, or the source is newer", () => {
    expect(isClientBuildStale(null, 1)).toBe(true);
    expect(isClientBuildStale(100, 200)).toBe(true);
  });

  it("is fresh when the build is as new as the source or newer", () => {
    expect(isClientBuildStale(200, 200)).toBe(false);
    expect(isClientBuildStale(300, 200)).toBe(false);
  });
});

describe("scratchServerEnv", () => {
  const SCRATCH_HOME = "/private/tmp/verify-home";
  const devCellEnv: NodeJS.ProcessEnv = {
    HOME: ACCOUNT_HOME,
    PATH: "/usr/bin:/bin",
    CLIENT_PORT: "6856",
    TMUX_TMPDIR: "/private/tmp/elsewhere",
    MULMOTERMINAL_PORT: "34567",
    LANG: "ja_JP.UTF-8",
  };

  it("drops CLIENT_PORT, so the scratch server serves this checkout's page instead of redirecting to a dev UI", () => {
    expect(scratchServerEnv(devCellEnv, SCRATCH_HOME)).not.toHaveProperty("CLIENT_PORT");
  });

  it("drops TMUX_TMPDIR, so the server's sockets land where scratchSocketPath computes them", () => {
    expect(scratchServerEnv(devCellEnv, SCRATCH_HOME)).not.toHaveProperty("TMUX_TMPDIR");
  });

  it("sets HOME to the scratch home and keeps every other variable as it was", () => {
    expect(scratchServerEnv(devCellEnv, SCRATCH_HOME)).toEqual({
      HOME: SCRATCH_HOME,
      PATH: "/usr/bin:/bin",
      MULMOTERMINAL_PORT: "34567",
      LANG: "ja_JP.UTF-8",
    });
  });

  it("drops a variable even when it is set to an empty string, which the server still treats as set", () => {
    const env = scratchServerEnv({ CLIENT_PORT: "", TMUX_TMPDIR: "" }, SCRATCH_HOME);
    expect(Object.keys(env)).toEqual(["HOME"]);
  });

  it("sets HOME on an empty environment and on one without HOME", () => {
    expect(scratchServerEnv({}, SCRATCH_HOME)).toEqual({ HOME: SCRATCH_HOME });
    expect(scratchServerEnv({ PATH: "/bin" }, SCRATCH_HOME)).toEqual({ PATH: "/bin", HOME: SCRATCH_HOME });
  });

  it("matches names exactly, so a variable that only contains a dropped name is kept", () => {
    const env = scratchServerEnv({ CLIENT_PORT_OLD: "1", MY_TMUX_TMPDIR: "2", client_port: "3" }, SCRATCH_HOME);
    expect(env).toEqual({ CLIENT_PORT_OLD: "1", MY_TMUX_TMPDIR: "2", client_port: "3", HOME: SCRATCH_HOME });
  });

  it("does not modify the environment it was given", () => {
    const parent = { ...devCellEnv };
    scratchServerEnv(parent, SCRATCH_HOME);
    expect(parent).toEqual(devCellEnv);
  });

  it("drops exactly the variables it names", () => {
    expect([...DROPPED_ENV_VARS].sort()).toEqual(["CLIENT_PORT", "TMUX_TMPDIR"]);
  });
});

// The helper runs its command on import, so its wiring is checked on its source: the server it spawns
// gets scratchServerEnv's environment, and the caller's is never handed on any other way.
describe("verify-scratch.ts spawns only with scratchServerEnv", () => {
  const helper = readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "scripts", "verify-scratch.ts"), "utf8");
  const count = (pattern: RegExp): number => [...helper.matchAll(pattern)].length;

  it("passes scratchServerEnv(process.env, …) to every spawn", () => {
    const spawns = count(/\bspawn(Sync)?\(/g);
    expect(spawns).toBeGreaterThan(0);
    expect(count(/\benv: scratchServerEnv\(process\.env, /g)).toBe(spawns);
  });

  it("reads process.env nowhere else", () => {
    expect(count(/process\.env\b/g)).toBe(count(/scratchServerEnv\(process\.env, /g));
  });
});
