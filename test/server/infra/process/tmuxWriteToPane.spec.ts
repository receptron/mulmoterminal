// @vitest-environment node
// What reaches the agent's pane (#4229). The first half replaces tmux to say what is asked of it. The second asks a real one,
// on a server named by an absolute socket with $TMUX removed, so that the live one is never reached.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnCapture, type Captured } from "../../../../server/infra/process/spawnCapture";

interface Run {
  args: string[];
  input: string | undefined;
  timeoutMs: number | undefined;
}
const tmux = vi.hoisted((): { answer: (run: Run) => Captured } => ({ answer: () => ({ status: null, stdout: "", stderr: "" }) }));
vi.mock("../../../../server/infra/process/spawnCapture.js", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  spawnCapture: (_file: string, args: string[], { input, timeoutMs }: { input?: string; timeoutMs?: number } = {}) => tmux.answer({ args, input, timeoutMs }),
}));
const { spawnCapture: run } = await vi.importActual<{ spawnCapture: typeof spawnCapture }>("../../../../server/infra/process/spawnCapture");
const { tmuxWriteToPane } = await import("../../../../server/infra/process/tmux");

const ID = "11111111-2222-4333-8444-555555555555";
const TEXT = '\u001b[200~a\n"$x"; 日本\u001b[201~';

it("hands a program its input", () => {
  expect(run(process.execPath, ["-e", "process.stdin.pipe(process.stdout)"], { input: TEXT }).stdout).toBe(TEXT);
});

describe("tmuxWriteToPane, by what tmux answers", () => {
  let runs: Run[] = [];
  const answers = (...given: Partial<Captured>[]) => {
    runs = [];
    tmux.answer = (asked) => {
      runs.push(asked);
      return { status: 0, stdout: "", stderr: "", ...given[runs.length - 1] };
    };
  };
  const verbs = () => runs.map(({ args }) => args[2]);
  const pasted = () => runs.map(({ args }) => /paste-buffer (-S )?-r -d/.exec(args.at(-1) ?? "")?.[0]);

  it("has written only when tmux says so", () => {
    answers({ stdout: "written\n" });
    expect(tmuxWriteToPane(ID, TEXT)).toBe(true);
    expect(runs).toMatchObject([{ input: TEXT }]);
    expect(pasted()).toEqual(["paste-buffer -S -r -d"]);
    [{ stdout: "" }, { status: 1, stdout: "written\n" }, { status: null }].forEach((said) => {
      answers(said);
      expect(tmuxWriteToPane(ID, TEXT)).toBe(false);
      expect(verbs()).toEqual(["load-buffer", "delete-buffer"]);
    });
  });
  it("tries once more without the flag that an older tmux refuses, and after no other failure, which may have written", () => {
    answers({ status: 1, stderr: "command paste-buffer: unknown flag -S" }, { stdout: "written\n" });
    expect(tmuxWriteToPane(ID, TEXT)).toBe(true);
    expect(pasted()).toEqual(["paste-buffer -S -r -d", "paste-buffer -r -d"]);
    answers({ status: 1, stderr: "can't find pane" });
    expect(tmuxWriteToPane(ID, TEXT)).toBe(false);
    expect(verbs()).toEqual(["load-buffer", "delete-buffer"]);
  });
  it("is short, and leaves no two writes one buffer", () => {
    const named = [1, 2].map(() => {
      answers({});
      tmuxWriteToPane(ID, TEXT);
      expect(runs.every(({ timeoutMs }) => timeoutMs !== undefined && timeoutMs <= 1000)).toBe(true);
      expect(runs[1]?.args.at(-1)).toBe(runs[0]?.args[4]);
      return runs[0]?.args[4];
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
  "keep.writeFileSync(file, '')",
].join("; ");

describe.skipIf(!hasTmux)("tmuxWriteToPane, on a real tmux", () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "mt-pane-"));
  const socket = path.join(dir, "s");
  const outside = Object.entries(process.env).filter(([name]) => name !== "TMUX" && name !== "TMUX_PANE");
  const env = { ...Object.fromEntries(outside), TERM: "xterm-256color" };
  const real = (args: string[], input?: string) => run("tmux", ["-S", socket, "-f", "/dev/null", ...args], { env, ...(input === undefined ? {} : { input }) });
  const pane = `=mt-${ID}:`;
  const received = (name: string) => readFileSync(path.join(dir, name), "utf8");
  const reader = (name: string, ...named: string[]) => ["env", process.execPath, "-e", KEEP_INPUT, path.join(dir, name), ...named];
  const isReading = async (name: string) => vi.waitFor(() => expect(existsSync(path.join(dir, name))).toBe(true), WAIT);
  const write = (text: string) => tmuxWriteToPane(ID, text);

  beforeAll(() => {
    // The server's own `-L <name>` is replaced by this one's socket.
    tmux.answer = ({ args, input }) => real(args.slice(2), input);
  });
  beforeEach(async () => {
    real(["kill-session", "-t", `=mt-${ID}`]);
    rmSync(path.join(dir, "agent"), { force: true });
    real(["new-session", "-d", "-s", `mt-${ID}`, ...reader("agent", `mt-${ID}`)]);
    await isReading("agent");
  }, 30_000);
  afterAll(() => {
    real(["kill-server"]);
    rmSync(dir, { recursive: true, force: true });
  });

  const refusesAll = () => {
    expect(write("LOST")).toBe(false);
    expect(real(["list-buffers"]).stdout).toBe("");
  };

  it("writes every byte as it is, however long, and then the Enter", async () => {
    const long = `${TEXT}${"長".repeat(8000)}`;
    expect([write(long), write("\r")]).toEqual([true, true]);
    await vi.waitFor(() => expect(received("agent")).toBe(`${long}\r`), WAIT);
    expect(real(["list-buffers"]).stdout).toBe("");
  });
  it("writes nothing while the pane takes no keys, and again once it does", async () => {
    real(["select-pane", "-d", "-t", pane]);
    refusesAll();
    real(["select-pane", "-e", "-t", pane]);
    real(["copy-mode", "-t", pane]);
    refusesAll();
    real(["send-keys", "-t", pane, "-X", "cancel"]);
    expect(write("KEPT")).toBe(true);
    await vi.waitFor(() => expect(received("agent")).toContain("KEPT"), WAIT);
    expect(received("agent")).toBe("KEPT");
  });
  it("writes nothing beside another pane or window", async () => {
    real(["split-window", "-t", pane, ...reader("other", `mt-${ID}`)]);
    await isReading("other");
    refusesAll();
    real(["kill-pane", "-a", "-t", pane]);
    real(["new-window", "-d", "-t", pane, ...reader("other", `mt-${ID}`)]);
    refusesAll();
    expect(received("other")).toBe("");
  });
  it("writes nothing to a pane left alone that is not the agent's", async () => {
    const agent = real(["display-message", "-p", "-t", pane, "#{pane_id}"]).stdout.trim();
    real(["split-window", "-t", pane, ...reader("left")]);
    real(["kill-pane", "-t", agent]);
    await isReading("left");
    refusesAll();
    expect(received("left")).toBe("");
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
