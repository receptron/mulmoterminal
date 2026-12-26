// @vitest-environment node
// Which codex has a file open on Windows. The script itself runs only there; elsewhere what is sent to PowerShell is checked.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { spawn, type ChildProcess } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type * as SpawnCapture from "../../../../server/infra/process/spawnCapture.js";

const spawnCaptureAsync = vi.hoisted(() => vi.fn<typeof SpawnCapture.spawnCaptureAsync>());
vi.mock("../../../../server/infra/process/spawnCapture.js", () => ({ spawnCaptureAsync }));
// As Windows resolves a mapped drive.
vi.mock("../../../../server/infra/fs/canonical-path.js", () => ({ canonicalPath: (target: string) => target.replace(/^Z:/, "\\\\srv\\home") }));
const { windowsCodexesWithOpen, windowsFilesOpenInCodex } = await import("../../../../server/infra/process/windows-open-files.js");

const answer = (stdout: string, status = 0) => spawnCaptureAsync.mockResolvedValue({ status, stdout, stderr: "" });
const sentScript = (): string => spawnCaptureAsync.mock.calls[0]?.[1].at(-1) ?? "";

beforeEach(() => spawnCaptureAsync.mockReset());

describe("what is asked of PowerShell", () => {
  it("gives the file as a quoted value, and reads one process per line", async () => {
    answer("10264\r\n8268\r\n");
    expect(await windowsCodexesWithOpen("C:\\Users\\O'Neil\\日本\\rollout-a.jsonl")).toEqual([10264, 8268]);
    expect(sentScript()).toContain("$given = @('C:\\Users\\O''Neil\\日本\\rollout-a.jsonl')\n");
  });

  it("gives the directory, the filter, the moment and the processes, and reads one file per line", async () => {
    answer("C:\\s\\rollout-a b.jsonl\r\n");
    expect(await windowsFilesOpenInCodex([12, 34], 1766700000000, "C:\\s", "rollout-*.jsonl")).toEqual(["C:\\s\\rollout-a b.jsonl"]);
    expect(sentScript()).toContain("$given = @('C:\\s', 'rollout-*.jsonl', '1766700000000', '12', '34')\n");
  });

  it("tells nobody from an answer that could not be had", async () => {
    answer("");
    expect(await windowsCodexesWithOpen("a")).toEqual([]);
    expect(await windowsFilesOpenInCodex([1], 0, "d", "*")).toEqual([]);
    answer("12\r\n", 1);
    expect(await windowsCodexesWithOpen("a")).toBeNull();
    expect(await windowsFilesOpenInCodex([1], 0, "d", "*")).toBeNull();
  });

  it.each([
    { on: "a share", at: "\\\\srv\\home\\.codex", asked: 0 },
    { on: "a drive mapped to one", at: "Z:\\.codex", asked: 0 },
    { on: "a disk", at: "C:\\s", asked: 2 },
  ])("is not asked about a file on $on: $asked of 2", async ({ at, asked }) => {
    answer("");
    const none = asked === 0 ? null : [];
    expect(await windowsCodexesWithOpen(`${at}\\rollout-a.jsonl`)).toEqual(none);
    expect(await windowsFilesOpenInCodex([1], 0, at, "*")).toEqual(none);
    expect(spawnCaptureAsync).toHaveBeenCalledTimes(asked);
  });

  it("ends the here-string at the start of a line, without which PowerShell reads no script", async () => {
    answer("");
    await windowsCodexesWithOpen("a");
    expect(sentScript()).toMatch(/@'\nusing System;[\s\S]*\n'@\n/);
  });

  it("goes to the PowerShell of the system, whatever PATH holds", async () => {
    vi.stubEnv("SystemRoot", "D:\\Win");
    answer("");
    await windowsCodexesWithOpen("a");
    expect(spawnCaptureAsync.mock.calls[0]?.[0]).toBe("D:\\Win\\System32\\WindowsPowerShell\\v1.0\\powershell.exe");
    vi.unstubAllEnvs();
  });

  it("stops at an error rather than answering with what it had", async () => {
    answer("");
    await windowsCodexesWithOpen("a");
    expect(sentScript()).toContain("$ErrorActionPreference = 'Stop'\n");
  });
});

const LIVE_TIMEOUT_MS = 120_000;
const HOLD_FILES = 'process.argv.slice(1).forEach((file) => require("node:fs").openSync(file, "a")); console.log("open"); setInterval(() => {}, 1000);';

describe.runIf(process.platform === "win32")("on Windows", () => {
  const ended: Promise<unknown>[] = [];
  const children: ChildProcess[] = [];
  let dir = "";
  const rollout = (day: string, name: string) => path.join(dir, "2026", "12", day, `rollout-${name}.jsonl`);
  const files = { a: "", b: "", closed: "", other: "", shared: "" };

  async function holding(image: string, held: string[]): Promise<number> {
    const exe = path.join(dir, image);
    if (!existsSync(exe)) copyFileSync(process.execPath, exe);
    const child = spawn(exe, ["-e", HOLD_FILES, ...held], { stdio: ["ignore", "pipe", "inherit"] });
    children.push(child);
    const closed = new Promise((resolve) => child.once("close", resolve).once("error", resolve));
    ended.push(closed);
    const isOpen = new Promise((resolve) => child.stdout.once("data", resolve));
    await Promise.race([isOpen, closed.then(() => Promise.reject(new Error(`${image} ended before it had its files open`)))]);
    return child.pid ?? 0;
  }
  let startedAtMs = 0;
  let first = 0;
  let second = 0;
  let sharing: number[] = [];
  let betweenSharingMs = 0;
  let reader = 0;

  beforeAll(async () => {
    const real = await vi.importActual<typeof SpawnCapture>("../../../../server/infra/process/spawnCapture.js");
    spawnCaptureAsync.mockImplementation(real.spawnCaptureAsync);
    dir = realpathSync.native(mkdtempSync(path.join(tmpdir(), "mt holders é日本'")));
    ["24", "25"].forEach((day) => mkdirSync(path.join(dir, "2026", "12", day), { recursive: true }));
    Object.assign(files, {
      a: rollout("24", "a"),
      b: rollout("25", "b"),
      closed: rollout("25", "closed"),
      shared: rollout("25", "shared"),
      other: path.join(dir, "2026", "other.jsonl"),
    });
    Object.values(files).forEach((file) => writeFileSync(file, ""));
    Array.from({ length: 40 }, (_, n) => writeFileSync(rollout("24", `idle-${n}`), ""));
    startedAtMs = Date.now() - 1;
    [first, second, reader] = [
      await holding("codex.exe", [files.a, files.other]),
      await holding("Codex-x64.exe", [files.b]),
      await holding("editor.exe", [files.a, files.closed]),
    ];
    const early = await holding("codex.exe", [files.shared]);
    betweenSharingMs = Date.now();
    await vi.waitUntil(() => Date.now() > betweenSharingMs + 10);
    sharing = [early, await holding("codex-indexer.exe", [files.shared])];
  }, LIVE_TIMEOUT_MS);

  beforeEach(async () => {
    const real = await vi.importActual<typeof SpawnCapture>("../../../../server/infra/process/spawnCapture.js");
    spawnCaptureAsync.mockImplementation(real.spawnCaptureAsync);
  });

  afterAll(async () => {
    children.forEach((child) => child.kill());
    await Promise.all(ended);
    rmSync(dir, { recursive: true, force: true, maxRetries: 10 });
  });

  it(
    "names the codex that has the file open, and no other program",
    async () => {
      expect(await windowsCodexesWithOpen(files.a)).toEqual([first]);
      expect(await windowsCodexesWithOpen(files.closed)).toEqual([]);
    },
    LIVE_TIMEOUT_MS,
  );

  it(
    "finds the files that the given codexes have open, among many, by the filter",
    async () => {
      const open = (pids: number[], startedBy = Date.now()) => windowsFilesOpenInCodex(pids, startedBy, dir, "rollout-*.jsonl");
      expect(await open([first, reader])).toEqual([files.a]);
      expect((await open([first, second]))?.sort()).toEqual([files.a, files.b].sort());
      expect(await open([reader])).toEqual([]);
      expect(await open([first, second], startedAtMs)).toEqual([]);
    },
    LIVE_TIMEOUT_MS,
  );

  it(
    "answers null when a codex that is not given has the file open too, as either may only read it",
    async () => {
      const open = (pids: number[], startedBy = Date.now()) => windowsFilesOpenInCodex(pids, startedBy, dir, "rollout-*.jsonl");
      expect(await open(sharing)).toEqual([files.shared]);
      expect(await open([...sharing.slice(0, 1), first])).toBeNull();
      expect(await open(sharing, betweenSharingMs)).toBeNull();
    },
    LIVE_TIMEOUT_MS,
  );

  it(
    "answers null for a directory that is not there",
    async () => {
      expect(await windowsFilesOpenInCodex([first], Date.now(), path.join(dir, "none"), "*")).toBeNull();
    },
    LIVE_TIMEOUT_MS,
  );
});
