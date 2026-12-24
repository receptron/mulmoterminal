// @vitest-environment node
// What reaches the agent's pane (#4229). The first half replaces tmux to say what is asked of it. The second asks a real one,
// on a server named by an absolute socket with $TMUX removed, so that the live one is never reached.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import type { WriteOutcome } from "../../../../server/infra/process/write-outcome";
import { spawnCapture, type Captured } from "../../../../server/infra/process/spawnCapture";

interface Run {
  args: string[];
  input: string | undefined;
  timeoutMs: number | undefined;
}
const tmux = vi.hoisted((): { answer: (run: Run) => Captured; later: string[][] } => ({
  answer: () => ({ status: null, stdout: "", stderr: "" }),
  later: [],
}));
vi.mock("../../../../server/infra/process/spawnCapture.js", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  spawnCaptureAsync: async (_file: string, args: string[]) => {
    tmux.later.push(args.slice(2));
    return { status: 0, stdout: "", stderr: "" };
  },
  spawnCapture: (_file: string, args: string[], { input, timeoutMs }: { input?: string; timeoutMs?: number } = {}) => tmux.answer({ args, input, timeoutMs }),
}));
const { spawnCapture: run } = await vi.importActual<{ spawnCapture: typeof spawnCapture }>("../../../../server/infra/process/spawnCapture");
const { paneExitWrapped } = await import("../../../../server/infra/process/tmux-pane-exit");
const { tmuxTypeBesideAgent, tmuxTypeIntoSession, tmuxTypeToAgent, tmuxSessionActivity, tmuxWriteToPane } =
  await import("../../../../server/infra/process/tmux");

const ID = "11111111-2222-4333-8444-555555555555";
const DOWN = "\u001b[B";
const INSIDE = 'a\n"$x"; 日本';
const TEXT = `\u001b[200~${INSIDE}\u001b[201~`;

it("hands a program its input", () => {
  expect(run(process.execPath, ["-e", "process.stdin.pipe(process.stdout)"], { input: TEXT }).stdout).toBe(TEXT);
});

describe("typing by name, by what tmux answers", () => {
  let runs: Run[] = [];
  const answers = (...given: Partial<Captured>[]) => {
    runs = [];
    tmux.later = [];
    tmux.answer = (asked) => {
      runs.push(asked);
      return { status: 0, stdout: "", stderr: "", ...given[runs.length - 1] };
    };
  };
  const flags = () => runs.map(({ args }) => /paste-buffer (-S )?-r -d/.exec(args.at(-2) ?? "")?.[0]);
  const loaded = () => (runs[0]?.args ?? []).flatMap((arg, at, args) => (["set-buffer", "load-buffer"].includes(arg) ? [args[at + 2]] : []));

  const chunks = [`\u0003${TEXT}`, DOWN, "x"].flatMap((chunk) =>
    [tmuxWriteToPane, tmuxTypeIntoSession, tmuxTypeToAgent, tmuxTypeBesideAgent].map((write) => ({ chunk, write })),
  );
  it.each<[Partial<Captured>, WriteOutcome]>([
    [{ stdout: "written\n" }, "written"],
    // Refused is only what says so, or never reached a server.
    [{ stdout: "refused\n" }, "refused"],
    [{ status: 1, stdout: "refused\n", stderr: "no buffer" }, "refused"],
    [{ status: null, notStarted: true }, "refused"],
    [{ status: 1, stderr: "no server running on /tmp/s" }, "refused"],
    [{ status: 1, stderr: "error connecting to /tmp/s (No such file or directory)" }, "refused"],
    [{ stdout: "" }, "unsure"],
    [{ status: 1 }, "unsure"],
    // The box was emptied, and the text's own buffer was gone.
    [{ status: 1, stderr: "no buffer mt-write" }, "unsure"],
    [{ status: 1, stderr: "server exited unexpectedly" }, "unsure"],
    [{ status: 1, stdout: "written\n" }, "unsure"],
    [{ status: null }, "unsure"],
    [{ status: null, stdout: "written\n" }, "unsure"],
  ])("takes %j for %s, and leaves no text behind", (said, outcome) => {
    chunks.forEach(({ chunk, write }) => {
      answers(said);
      expect(write(ID, chunk)).toBe(outcome);
      expect(runs).toHaveLength(1);
      expect(loaded()).toHaveLength(chunk === "x" ? 1 : 2);
      expect(tmux.later).toEqual(outcome === "written" ? [] : loaded().map((buffer) => ["delete-buffer", "-b", buffer]));
    });
  });
  it.each([
    "command paste-buffer: unknown flag -S",
    // tmux 3.2a
    "usage: paste-buffer [-dpr] [-s separator] [-b buffer-name] [-t target-pane]",
  ])("tries once more without the flag that an older tmux refuses: %s", (stderr) => {
    chunks.forEach(({ chunk, write }) => {
      answers({ status: 1, stderr }, { stdout: "written\n" });
      expect(write(ID, chunk)).toBe("written");
      expect(flags()).toEqual(["paste-buffer -S -r -d", "paste-buffer -r -d"]);
      expect(runs[1]?.args.join(" ")).not.toContain("-S -r");
    });
  });
  it("is short, and leaves no two writes one buffer", () => {
    const named = [1, 2].flatMap(() => {
      answers({});
      tmuxWriteToPane(ID, TEXT);
      expect(runs.every(({ timeoutMs }) => timeoutMs !== undefined && timeoutMs <= 1000)).toBe(true);
      return loaded();
    });
    expect(new Set(named).size).toBe(2);
  });
});

const hasTmux = process.platform !== "win32" && run("tmux", ["-V"]).status === 0;
const WAIT = { timeout: 20_000, interval: 50 };
// Its file is there from when it reads keys as they come.
const KEEP_INPUT = [
  "const [file, keep] = [process.argv[1], require('node:fs')]",
  "process.stdin.setRawMode(true).on('data', (keys) => keep.appendFileSync(file, keys))",
  // A mode it is told to ask for, before it says that it is there.
  "process.stdout.write((process.argv[2] ?? '').startsWith('\\u001b') ? process.argv[2] : '', () => keep.writeFileSync(file, ''))",
].join("; ");

describe.skipIf(!hasTmux)("tmuxWriteToPane, on a real tmux", () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "mt-pane-"));
  const socket = path.join(dir, "s");
  const outside = Object.entries(process.env).filter(([name]) => name !== "TMUX" && name !== "TMUX_PANE");
  const env = { ...Object.fromEntries(outside), TERM: "xterm-256color" };
  const real = (args: string[], input?: string) => run("tmux", ["-S", socket, "-f", "/dev/null", ...args], { env, ...(input === undefined ? {} : { input }) });
  const pane = `=mt-${ID}:`;
  const received = (name: string) => readFileSync(path.join(dir, name), "utf8");
  const reader = (name: string, ...given: string[]) => ["env", process.execPath, "-e", KEEP_INPUT, path.join(dir, name), ...given];
  const recorded = ([file = "", ...args]: string[]) => {
    const wrapped = paneExitWrapped(`mt-${ID}`, file, args);
    return [wrapped.file, ...wrapped.args];
  };
  const isReading = async (name: string) => vi.waitFor(() => expect(existsSync(path.join(dir, name))).toBe(true), WAIT);
  const write = (text: string) => tmuxWriteToPane(ID, text);

  beforeAll(() => {
    // The server's own `-L <name>` is replaced by this one's socket.
    tmux.answer = ({ args, input }) => real(args.slice(2), input);
  });
  beforeEach(async () => {
    real(["kill-session", "-t", `=mt-${ID}`]);
    ["agent", "asking", "other", "another"].forEach((name) => rmSync(path.join(dir, name), { force: true }));
    real(["new-session", "-d", "-s", `mt-${ID}`, ...recorded(reader("agent"))]);
    await isReading("agent");
  }, 30_000);
  afterAll(() => {
    real(["kill-server"]);
    rmSync(dir, { recursive: true, force: true });
  });

  const refusesAll = () => {
    expect(write("LOST")).toBe("refused");
    expect(real(["list-buffers"]).stdout).toBe("");
  };

  it("writes every byte as it is, however long, and then the Enter", async () => {
    const long = `${INSIDE}${"長".repeat(8000)}`;
    expect([write(long), write(TEXT), write("\r")]).toEqual(["written", "written", "written"]);
    await vi.waitFor(() => expect(received("agent")).toBe(`${long}${INSIDE}\r`), WAIT);
    expect(real(["list-buffers"]).stdout).toBe("");
  });
  it("counts as use of the session, which tmux does not see, and a refused one does not", () => {
    const old = Number(real(["display-message", "-p", "-t", pane, "#{session_activity}"]).stdout);
    const inAWeek = new Date((old + 604_800) * 1000);
    const usedAt = () => tmuxSessionActivity()?.get(ID);
    vi.useFakeTimers({ now: inAWeek, toFake: ["Date"] });
    real(["select-pane", "-d", "-t", pane]);
    expect([write("LOST"), usedAt()]).toEqual(["refused", old]);
    real(["select-pane", "-e", "-t", pane]);
    expect([write("KEPT"), usedAt()]).toEqual(["written", old + 604_800]);
    vi.useRealTimers();
  });
  it("writes nothing while the pane takes no keys, and again once it does", async () => {
    real(["select-pane", "-d", "-t", pane]);
    refusesAll();
    real(["select-pane", "-e", "-t", pane]);
    real(["copy-mode", "-t", pane]);
    refusesAll();
    real(["send-keys", "-t", pane, "-X", "cancel"]);
    expect(write("KEPT")).toBe("written");
    await vi.waitFor(() => expect(received("agent")).toContain("KEPT"), WAIT);
    expect(received("agent")).toBe("KEPT");
  });
  it("writes nothing beside another pane or window", async () => {
    real(["split-window", "-t", pane, ...recorded(reader("other"))]);
    await isReading("other");
    refusesAll();
    real(["kill-pane", "-a", "-t", pane]);
    real(["new-window", "-d", "-t", pane, ...recorded(reader("other"))]);
    refusesAll();
    expect(received("other")).toBe("");
  });
  it("writes nothing to a pane left alone that is not the agent's", async () => {
    const agent = real(["display-message", "-p", "-t", pane, "#{pane_id}"]).stdout.trim();
    real(["split-window", "-t", pane, ...reader("left", `mt-${ID}`)]);
    real(["kill-pane", "-t", agent]);
    await isReading("left");
    refusesAll();
    expect(received("left")).toBe("");
  });
  describe("tmuxTypeIntoSession", () => {
    const type = (text: string) => tmuxTypeIntoSession(ID, text);
    const typed = (...texts: string[]) => expect(texts.map(type)).toEqual(texts.map(() => "written"));
    const both = (name: string, text: string) => vi.waitFor(() => expect(received(name)).toBe(text), WAIT);
    const isInMode = () => real(["display-message", "-p", "-t", pane, "#{pane_in_mode}"]).stdout.trim() === "1";
    const asks = async (modes: string) => {
      real(["respawn-pane", "-k", "-t", pane, ...reader("asking", modes)]);
      await isReading("asking");
    };
    const long = `\u001b[200~${"長".repeat(8000)}\n\tend\u001b[201~`;

    it("marks a paste only for a program that asked for it, and leaves every other byte as it is", async () => {
      typed(TEXT, `\u0003${TEXT}`, "\r", "\u001b\r", "\u001b", "2");
      await both("agent", `${INSIDE}\u0003${INSIDE}\r\u001b\r\u001b2`);
      await asks("\u001b[?2004h");
      typed(TEXT, `\u0003${long}`);
      await both("asking", `${TEXT}\u0003${long}`);
      expect(real(["list-buffers"]).stdout).toBe("");
    });
    it("gives a cursor key the form the program asked for", async () => {
      typed(DOWN, `${DOWN}${DOWN}`);
      await both("agent", DOWN.repeat(3));
      await asks("\u001b[?1h");
      typed(DOWN, "[B");
      await both("asking", "\u001bOB[B");
      expect(real(["list-buffers"]).stdout).toBe("");
    });
    it("keeps the marks of a paste while history or a list is shown, which closes, and leaves it open for a key", async () => {
      await asks("\u001b[?2004h\u001b[?1h");
      real(["copy-mode", "-t", pane]);
      typed("q", DOWN);
      expect(isInMode()).toBe(true);
      typed(`\u0003${TEXT}`);
      expect(isInMode()).toBe(false);
      real(["choose-buffer", "-t", pane]);
      real(["choose-tree", "-t", pane]);
      expect(isInMode()).toBe(true);
      typed(TEXT);
      expect(isInMode()).toBe(false);
      await both("asking", `q\u001bOB\u0003${TEXT}${TEXT}`);
    });
    it("goes to the pane the user is on in a terminal they have split", async () => {
      real(["split-window", "-t", pane, ...reader("other", `mt-${ID}`)]);
      await isReading("other");
      typed("here");
      await both("other", "here");
      expect(received("agent")).toBe("");
    });
    it("types to the agent only while its pane is the current one, and never to one left when it has ended", async () => {
      const toAgent = (...texts: string[]) => texts.map((text) => tmuxTypeToAgent(ID, text));
      const agent = real(["display-message", "-p", "-t", pane, "#{pane_id}"]).stdout.trim();
      const keys = ["\u0003", TEXT, "\r", DOWN];
      const refused = keys.map(() => "refused");
      real(["split-window", "-t", pane, ...reader("other", `mt-${ID}`)]);
      await isReading("other");
      expect(toAgent(...keys)).toEqual(refused);
      real(["copy-mode", "-t", pane]);
      expect(toAgent(...keys)).toEqual(refused);
      expect(isInMode()).toBe(true);
      real(["select-pane", "-t", agent]);
      real(["copy-mode", "-t", pane]);
      expect(toAgent("\r", TEXT)).toEqual(["written", "written"]);
      expect(isInMode()).toBe(false);
      await both("agent", `\r${INSIDE}`);
      real(["select-pane", "-d", "-t", pane]);
      expect(toAgent(...keys)).toEqual(refused);
      real(["kill-pane", "-t", agent]);
      real(["copy-mode", "-q", "-t", pane]);
      expect(toAgent(...keys)).toEqual(refused);
      typed("mine");
      await both("other", "mine");
      expect(real(["list-buffers"]).stdout).toBe("");
    });
    it("types to the agent whatever other windows there are, while its own is the current one", async () => {
      const toAgent = (text: string) => tmuxTypeToAgent(ID, text);
      const agent = real(["display-message", "-p", "-t", pane, "#{pane_id}"]).stdout.trim();
      const other = real(["new-window", "-d", "-P", "-F", "#{window_id}", "-t", pane, ...reader("other", `mt-${ID}`)]).stdout.trim();
      await isReading("other");
      expect(toAgent("a")).toBe("written");
      real(["select-window", "-t", other]);
      expect([TEXT, "\r"].map(toAgent)).toEqual(["refused", "refused"]);
      real(["select-window", "-t", agent]);
      expect(toAgent("b")).toBe("written");
      await both("agent", "ab");
      expect(received("other")).toBe("");
    });
    it("types beside the agent only while another pane is the current one, never to the agent's own", async () => {
      const beside = (...texts: string[]) => texts.map((text) => tmuxTypeBesideAgent(ID, text));
      const agent = real(["display-message", "-p", "-t", pane, "#{pane_id}"]).stdout.trim();
      expect(beside("LOST", "\r")).toEqual(["refused", "refused"]);
      real(["select-pane", "-d", "-t", pane]);
      expect(beside("LOST")).toEqual(["refused"]);
      real(["select-pane", "-e", "-t", pane]);
      real(["split-window", "-t", pane, ...reader("other", `mt-${ID}`)]);
      await isReading("other");
      expect(beside("ls", "\r")).toEqual(["written", "written"]);
      await both("other", "ls\r");
      real(["select-pane", "-d", "-t", pane]);
      expect(beside("LOST")).toEqual(["refused"]);
      real(["select-pane", "-e", "-t", pane]);
      real(["select-pane", "-t", agent]);
      expect(beside("LOST")).toEqual(["refused"]);
      expect(received("agent")).toBe("");
    });
    it("says so when nothing reads it: input off, the program ended, no session", async () => {
      const refuses = () => {
        [`\u0003${TEXT}`, DOWN, "LOST"].forEach((text) => expect(type(text)).toBe("refused"));
        expect(real(["list-buffers"]).stdout).toBe("");
      };
      real(["select-pane", "-d", "-t", pane]);
      real(["copy-mode", "-t", pane]);
      refuses();
      expect(isInMode()).toBe(true);
      real(["copy-mode", "-q", "-t", pane]);
      real(["select-pane", "-e", "-t", pane]);
      typed("KEPT");
      await both("agent", "KEPT");
      real(["set-option", "-p", "-t", pane, "remain-on-exit", "on"]);
      real(["respawn-pane", "-k", "-t", pane, "true"]);
      await vi.waitFor(() => expect(real(["display-message", "-p", "-t", pane, "#{pane_dead}"]).stdout.trim()).toBe("1"), WAIT);
      refuses();
      real(["new-session", "-d", "-s", "mt-another", ...reader("another")]);
      await isReading("another");
      real(["kill-session", "-t", `=mt-${ID}`]);
      refuses();
      expect(received("another")).toBe("");
      real(["kill-session", "-t", "=mt-another"]);
    });
  });
  it("says so when there is no server", () => {
    tmux.answer = ({ args, input }) => run("tmux", ["-S", path.join(dir, "none"), ...args.slice(2)], { env, ...(input === undefined ? {} : { input }) });
    expect([write(TEXT), tmuxTypeIntoSession(ID, TEXT)]).toEqual(["refused", "refused"]);
    tmux.answer = ({ args, input }) => real(args.slice(2), input);
  });
  it("writes nothing where there is no session", async () => {
    real(["new-session", "-d", "-s", "mt-another", ...reader("another")]);
    await isReading("another");
    real(["kill-session", "-t", `=mt-${ID}`]);
    refusesAll();
    expect(received("another")).toBe("");
    real(["kill-session", "-t", "=mt-another"]);
  });
});
