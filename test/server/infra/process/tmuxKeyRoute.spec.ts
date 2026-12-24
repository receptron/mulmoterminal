// @vitest-environment node
// Whether a key through our tmux client reaches the pane (#4027): the probes at the process boundary,
// and the rule that reads them. Every state tmux does not report plainly counts as "cannot say".
import { describe, expect, it, vi } from "vitest";
import { PORT } from "../../../../server/config/env";
import { EXIT_RECORDER_NAME } from "../../../../server/infra/process/tmux-pane-exit";
import { IS_AGENTS_PANE_FORMAT, isAgentPaneAlone, keysReachPane, parseClients, parsePaneInput } from "../../../../server/infra/process/tmux-key-route";

// Each probe answers something different, so a probe wired to the wrong parser cannot pass.
const STDOUT: Record<string, string> = {
  "display-message": "0|1\n",
  "list-clients": "41|0|root\n42|1|prefix\n",
  "capture-pane": "captured pane\n",
  "show-environment": "",
};
let status: number | null = 0;
const answer = (args: string[]) => ({
  status,
  stdout: STDOUT[args.find((arg) => arg in STDOUT) ?? ""] ?? "",
  stderr: "",
});
const spawned = vi.hoisted(() => ({
  sync: [] as { args: string[]; timeoutMs: number | undefined }[],
  async: [] as string[][],
  asyncBounds: [] as (number | undefined)[],
}));
vi.mock("../../../../server/infra/process/spawnCapture.js", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  spawnCapture: (_file: string, args: string[], options: { timeoutMs?: number } = {}) => {
    spawned.sync.push({ args, timeoutMs: options.timeoutMs });
    return answer(args);
  },
  spawnCaptureAsync: async (_file: string, args: string[], options: { timeoutMs?: number } = {}) => {
    spawned.async.push(args);
    spawned.asyncBounds.push(options.timeoutMs);
    return answer(args);
  },
}));

const {
  tmuxAgentPaneAlone,
  tmuxBracketedPaste,
  tmuxClientShows,
  tmuxSessionShownBy,
  tmuxStartedHere,
  tmuxCaptureAgentScreenAsync,
  tmuxCaptureVisiblePaneAsync,
  tmuxKeyRouteAsync,
  tmuxKeyRouteNow,
} = await import("../../../../server/infra/process/tmux");
const ID = "11111111-2222-4333-8444-555555555555";

// Each probe must name the exact pane or session: `=mt-<id>:` is the pane, `=mt-<id>` the session.
// The subcommand and everything after it (the socket flags before it are the server's, not the probe's).
const probeOf = (args: readonly string[]): string[] => args.slice(args.findIndex((arg) => arg in STDOUT));
const PANE_TARGET = `=mt-${ID}:`;
const SESSION_TARGET = `=mt-${ID}`;
const PANE_PROBE = ["display-message", "-p", "-t", PANE_TARGET, "#{pane_in_mode}|#{pane_input_off}"];
const CLIENT_PROBE = ["list-clients", "-t", SESSION_TARGET, "-F", "#{client_pid}|#{client_readonly}|#{client_key_table}"];
const ROUTE = {
  pane: { inMode: false, inputOff: true },
  clients: [
    { pid: 41, readonly: false, keyTable: "root" },
    { pid: 42, readonly: true, keyTable: "prefix" },
  ],
};

describe("the tmux probes", () => {
  it("asks the exact pane and session synchronously, each with a short bound, and parses each answer", () => {
    spawned.sync = [];
    expect(tmuxKeyRouteNow(ID)).toEqual(ROUTE);
    expect(spawned.sync.map(({ args }) => probeOf(args))).toEqual([PANE_PROBE, CLIENT_PROBE]);
    expect(spawned.sync.every(({ timeoutMs }) => timeoutMs !== undefined && timeoutMs <= 1000)).toBe(true);
  });

  it("reads without blocking: the same probes, and the visible pane with no history", async () => {
    spawned.sync = [];
    spawned.async = [];
    expect(await tmuxKeyRouteAsync(ID)).toEqual(ROUTE);
    expect(await tmuxCaptureVisiblePaneAsync(ID)).toBe("captured pane\n");
    expect(spawned.sync).toEqual([]);
    // The whole argv: without -p tmux prints to the status line and puts a capture in a paste buffer.
    expect(spawned.async.map(probeOf)).toEqual([PANE_PROBE, CLIENT_PROBE, ["capture-pane", "-p", "-e", "-t", PANE_TARGET]]);
  });
});

describe("tmuxAgentPaneAlone", () => {
  it("asks for the panes, the windows and the pane's own command beside the write, in a short bound", () => {
    spawned.sync = [];
    expect(tmuxAgentPaneAlone(ID, true)).toBe(false);
    expect(spawned.sync.map(({ args }) => probeOf(args))).toEqual([
      ["display-message", "-p", "-t", PANE_TARGET, `#{window_panes}|#{session_windows}|#{m:*${EXIT_RECORDER_NAME}*#{session_name}*,#{pane_start_command}}`],
    ]);
    expect(spawned.sync.every(({ timeoutMs }) => timeoutMs !== undefined && timeoutMs <= 1000)).toBe(true);
  });
});

describe("a probe that failed", () => {
  it("says nothing, whatever it printed", () => {
    const [pane, env] = [STDOUT["display-message"] ?? "", STDOUT["show-environment"] ?? ""];
    [STDOUT["display-message"], STDOUT["show-environment"]] = ["1|1|1\n", `MULMOTERMINAL_PORT=${String(PORT)}\n`];
    expect([tmuxAgentPaneAlone(ID, true), tmuxStartedHere(ID)]).toEqual([true, true]);
    status = 1;
    expect([tmuxAgentPaneAlone(ID, true), tmuxStartedHere(ID)]).toEqual([false, false]);
    status = 0;
    [STDOUT["display-message"], STDOUT["show-environment"]] = [pane, env];
  });
});

describe("tmuxBracketedPaste", () => {
  it("is asked in a short bound, since a message's Enter may be waiting", () => {
    spawned.sync = [];
    tmuxBracketedPaste(ID);
    expect(spawned.sync.map(({ args }) => probeOf(args))).toEqual([["display-message", "-p", "-t", PANE_TARGET, "#{bracket_paste_flag}"]]);
    expect(spawned.sync.every(({ timeoutMs }) => timeoutMs !== undefined && timeoutMs <= 1000)).toBe(true);
  });
});

describe("tmuxClientShows", () => {
  it("is known only of a client that is listed, by its session", () => {
    const clients = STDOUT["list-clients"];
    STDOUT["list-clients"] = `41|mt-${ID}\n42|mt-${ID}0\n43|other\n`;
    spawned.sync = [];
    const shows = () => [41, 42, 43, 4].map((client) => tmuxClientShows(ID, client));
    expect(shows()).toEqual([true, false, false, null]);
    expect(spawned.sync.every(({ timeoutMs }) => timeoutMs !== undefined && timeoutMs <= 1000)).toBe(true);
    status = 1;
    expect(shows()).toEqual([null, null, null, null]);
    status = 0;
    STDOUT["list-clients"] = clients;
  });
});

describe("tmuxSessionShownBy", () => {
  it("is the session of that very client, and only one of ours", async () => {
    const clients = STDOUT["list-clients"];
    STDOUT["list-clients"] = `141|mt-${ID}0\n41|mt-${ID}\n43|other\n`;
    const shown = () => Promise.all([41, 141, 43, 4].map((client) => tmuxSessionShownBy(client)));
    expect(await shown()).toEqual([ID, `${ID}0`, null, null]);
    [spawned.async, spawned.asyncBounds] = [[], []];
    await tmuxSessionShownBy(41);
    expect([spawned.async.map(probeOf), spawned.asyncBounds]).toEqual([[["list-clients", "-F", "#{client_pid}|#{session_name}"]], [1000]]);
    status = 1;
    expect(await shown()).toEqual([null, null, null, null]);
    status = 0;
    STDOUT["list-clients"] = clients;
  });
});

describe("tmuxCaptureAgentScreenAsync", () => {
  it("is the screen only where the pane is the agent's, asked and captured in one short run", async () => {
    const pane = STDOUT["display-message"];
    const read = async (stdout: string) => {
      STDOUT["display-message"] = stdout;
      return tmuxCaptureAgentScreenAsync(ID);
    };
    Object.assign(spawned, { async: [], asyncBounds: [] });
    expect(await read("1\n❯ 1. Yes\n  2. No\n")).toBe("❯ 1. Yes\n  2. No\n");
    expect(spawned.async.map(probeOf)).toEqual([
      ["display-message", "-p", "-t", PANE_TARGET, IS_AGENTS_PANE_FORMAT, ";", "capture-pane", "-p", "-e", "-t", PANE_TARGET],
    ]);
    expect(spawned.asyncBounds.every((bound) => bound !== undefined && bound <= 1000)).toBe(true);
    expect([await read("0\n$ \n"), await read("")]).toEqual([null, null]);
    status = 1;
    expect(await read("1\n❯ ")).toBeNull();
    status = 0;
    STDOUT["display-message"] = pane;
  });
});

describe("tmuxStartedHere", () => {
  it("is for a session that carries this server's own port, asked in a short bound", () => {
    spawned.sync = [];
    const own = String(PORT);
    const said = [`MULMOTERMINAL_PORT=${own}\n`, `MULMOTERMINAL_PORT=${own}1\n`, "-MULMOTERMINAL_PORT\n", ""].map((stdout) => {
      STDOUT["show-environment"] = stdout;
      return tmuxStartedHere(ID);
    });
    expect(said).toEqual([true, false, false, false]);
    expect(spawned.sync.map(({ args }) => probeOf(args))[0]).toEqual(["show-environment", "-t", SESSION_TARGET, "MULMOTERMINAL_PORT"]);
    expect(spawned.sync.every(({ timeoutMs }) => timeoutMs !== undefined && timeoutMs <= 1000)).toBe(true);
  });
});

describe("parsePaneInput", () => {
  it("reads the mode count and the input flag, and nothing else", () => {
    expect(parsePaneInput("0|0\n")).toEqual({ inMode: false, inputOff: false });
    expect(parsePaneInput("1|0")).toEqual({ inMode: true, inputOff: false });
    expect(parsePaneInput("0|1")).toEqual({ inMode: false, inputOff: true });
    ["", "0", "0|", "x|0", "0|x"].forEach((stdout) => expect(parsePaneInput(stdout), stdout).toBeNull());
  });
});

describe("isAgentPaneAlone", () => {
  it("is for a session's only pane, and one its recorder started where there is a recorder", () => {
    expect(isAgentPaneAlone("1|1|1\n", true)).toBe(true);
    // The user split it, and the agent's own pane has ended: what is left is their shell.
    expect(isAgentPaneAlone("1|1|0", true)).toBe(false);
    expect(isAgentPaneAlone("1|1|0", false)).toBe(true);
    ["2|1|1", "1|2|1", "1|1", "", "||1"].forEach((stdout) => expect(isAgentPaneAlone(stdout, true), stdout).toBe(false));
    ["2|1|0", "1|2|0", ""].forEach((stdout) => expect(isAgentPaneAlone(stdout, false), stdout).toBe(false));
  });
});

describe("parseClients", () => {
  it("reads one client a line; an unreadable read-only flag counts as read-only", () => {
    expect(parseClients("29421|0|root\n301|1|root\n\nabc|0|root\n0|0|root\n77|\n")).toEqual([
      { pid: 29421, readonly: false, keyTable: "root" },
      { pid: 301, readonly: true, keyTable: "root" },
      { pid: 77, readonly: true, keyTable: "" },
    ]);
    expect(parseClients("")).toEqual([]);
  });
});

describe("keysReachPane", () => {
  const PANE = { inMode: false, inputOff: false };
  const OURS = { pid: 1, readonly: false, keyTable: "root" };

  it("is true only for our writable client, no prefix pending, on a pane in no mode with input on", () => {
    expect(keysReachPane({ pane: PANE, clients: [OURS] }, 1)).toBe(true);
    expect(keysReachPane({ pane: PANE, clients: [{ ...OURS, pid: 2 }, OURS] }, 1)).toBe(true);
  });

  it("is false for a client elsewhere, read-only or mid-prefix, and a pane in a mode or with input off", () => {
    expect(keysReachPane({ pane: PANE, clients: [{ ...OURS, pid: 2 }] }, 1)).toBe(false);
    expect(keysReachPane({ pane: PANE, clients: [{ ...OURS, readonly: true }] }, 1)).toBe(false);
    expect(keysReachPane({ pane: PANE, clients: [{ ...OURS, keyTable: "prefix" }] }, 1)).toBe(false);
    expect(keysReachPane({ pane: PANE, clients: [{ ...OURS, keyTable: "" }] }, 1)).toBe(false);
    expect(keysReachPane({ pane: { ...PANE, inMode: true }, clients: [OURS] }, 1)).toBe(false);
    expect(keysReachPane({ pane: { ...PANE, inputOff: true }, clients: [OURS] }, 1)).toBe(false);
  });

  it("cannot say when either probe went unanswered", () => {
    expect(keysReachPane({ pane: null, clients: [OURS] }, 1)).toBeNull();
    expect(keysReachPane({ pane: PANE, clients: null }, 1)).toBeNull();
  });
});
