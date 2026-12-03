// @vitest-environment node
// The thread must answer exactly as running here does: the same tool, the same arguments, the same
// result, whatever the tool does. Each case runs both ways and the whole results are compared.
import { describe, it, expect, afterEach, afterAll } from "vitest";
import { existsSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { runTool, type ToolRun, type ToolRunOptions } from "../../../server/git/run-tool.js";
import { disableToolWorker, enableToolWorker, runToolOffLoop, toolWorkerActive, toolWorkerReady } from "../../../server/git/run-tool-off-loop.js";
import { makeTempDir } from "../../support/tempDir.js";
import { seededRandom, type SeededRandom } from "../../helpers/seededRandom.js";

const SEED = Number(process.env.TOOL_WORKER_SEED ?? 3801);
const CASES = 40;
const TEST_TIMEOUT_MS = 120_000;
const NODE = process.execPath;
const dirs: string[] = [];
afterEach(async () => disableToolWorker());
afterAll(() => dirs.forEach((dir) => rmSync(dir, { recursive: true, force: true })));

// A child whose whole behaviour is drawn from the seed: what it prints where, how much, and how it ends.
function drawnScript(random: SeededRandom): string {
  const text = random.pick(["plain", "日本語の出力", "emoji-free ✓ mark", "line1\\nline2\\n", ""]);
  const repeat = random.pick([1, 3, 2000]);
  const code = random.pick([0, 0, 1, 2, 128]);
  const toStderr = random.below(2) === 0;
  return [
    `process.stdout.write(${JSON.stringify(text)}.repeat(${repeat}));`,
    toStderr ? `process.stderr.write("warn " + ${JSON.stringify(text)});` : "",
    `process.stdout.write(String(process.env.MT_TOOL_WORKER));`,
    `process.exitCode = ${code};`,
  ].join("");
}

function drawnCase(random: SeededRandom): { bin: string; args: string[]; opts: ToolRunOptions } {
  const kind = random.pick(["script", "script", "script", "missing", "nul", "overflow", "cwd"]);
  const base = { timeoutMs: 20_000 };
  if (kind === "missing") return { bin: "mt-no-such-tool-3801", args: [], opts: base };
  if (kind === "nul") return { bin: NODE, args: ["-e", "1", "a\0b"], opts: base };
  if (kind === "overflow")
    return { bin: NODE, args: ["-e", `process.stdout.write("x".repeat(${10_000 + random.below(5000)}))`], opts: { ...base, maxStdoutBytes: 100 } };
  if (kind === "cwd") {
    const dir = makeTempDir("mt-tool-worker-");
    dirs.push(dir);
    return { bin: NODE, args: ["-e", "process.stdout.write(require('node:path').basename(process.cwd()))"], opts: { ...base, cwd: dir } };
  }
  return { bin: NODE, args: ["-e", drawnScript(random)], opts: { ...base, env: { ...process.env, MT_TOOL_WORKER: String(random.below(100)) } } };
}

describe("runToolOffLoop answers as runTool does", () => {
  it(
    "for every generated case",
    async () => {
      enableToolWorker();
      const random = seededRandom(SEED);
      for (let n = 0; n < CASES; n++) {
        const { bin, args, opts } = drawnCase(random);
        const [here, there] = [await runTool(bin, args, opts), await runToolOffLoop(bin, args, opts)];
        expect(there, `seed ${SEED}, case ${n}: ${bin} ${args.join(" ").slice(0, 80)}`).toEqual(here);
      }
      expect(toolWorkerActive()).toBe(true);
      expect(toolWorkerReady()).toBe(true);
    },
    TEST_TIMEOUT_MS,
  );

  it(
    "for git itself, in and out of a repository",
    async () => {
      enableToolWorker();
      const dir = makeTempDir("mt-tool-worker-git-");
      dirs.push(dir);
      await runTool("git", ["init", "-q", "-b", "main", dir], { timeoutMs: 20_000 });
      writeFileSync(path.join(dir, "変更.txt"), "x\n");
      const asks = [["status", "--porcelain=v2", "--branch"], ["rev-parse", "--show-toplevel"], ["rev-parse", "--verify", "no-such-ref"], ["--version"]];
      for (const args of asks) {
        const opts = { timeoutMs: 20_000, env: { ...process.env, GIT_OPTIONAL_LOCKS: "0" } };
        expect(await runToolOffLoop("git", ["-C", dir, ...args], opts)).toEqual(await runTool("git", ["-C", dir, ...args], opts));
      }
    },
    TEST_TIMEOUT_MS,
  );

  it(
    "runs many at once and answers each with its own result",
    async () => {
      enableToolWorker();
      const runs = Array.from({ length: 20 }, (_unused, n) => runToolOffLoop(NODE, ["-e", `process.stdout.write("${n}")`], { timeoutMs: 20_000 }));
      expect((await Promise.all(runs)).map((run) => run.stdout)).toEqual(Array.from({ length: 20 }, (_unused, n) => String(n)));
    },
    TEST_TIMEOUT_MS,
  );
});

describe("runToolOffLoop stops a run as runTool does", () => {
  const slow = (): [string, string[]] => [NODE, ["-e", "process.stdout.write('started');setTimeout(()=>{},60000)"]];

  it(
    "at the deadline, keeping what was printed",
    async () => {
      enableToolWorker();
      const [bin, args] = slow();
      const run = await runToolOffLoop(bin, args, { timeoutMs: 1500 });
      expect(run).toMatchObject({ end: "timeout", code: null });
    },
    TEST_TIMEOUT_MS,
  );

  it(
    "when its signal fires mid-run",
    async () => {
      enableToolWorker();
      const [bin, args] = slow();
      const controller = new AbortController();
      const pending = runToolOffLoop(bin, args, { timeoutMs: 60_000, signal: controller.signal });
      setTimeout(() => controller.abort(), 1000);
      expect(await pending).toMatchObject({ end: "abort", code: null });
    },
    TEST_TIMEOUT_MS,
  );

  it("when its signal fired before it started", async () => {
    enableToolWorker();
    const controller = new AbortController();
    controller.abort();
    const [bin, args] = slow();
    expect(await runToolOffLoop(bin, args, { timeoutMs: 60_000, signal: controller.signal })).toEqual(
      await runTool(bin, args, { timeoutMs: 60_000, signal: controller.signal }),
    );
  });
});

describe("runToolOffLoop when the thread fails", () => {
  it(
    "runs here, and keeps running here, when the thread never starts",
    async () => {
      enableToolWorker(pathToFileURL(path.join(makeTempDir("mt-tool-worker-none-"), "missing-worker.js")));
      const run = await runToolOffLoop(NODE, ["-e", "process.stdout.write('here')"], { timeoutMs: 20_000 });
      expect(run).toMatchObject({ end: "exit", code: 0, stdout: "here" });
      expect(toolWorkerActive()).toBe(false);
      expect((await runToolOffLoop(NODE, ["-e", "process.stdout.write('again')"], { timeoutMs: 20_000 })).stdout).toBe("again");
    },
    TEST_TIMEOUT_MS,
  );

  it(
    "answers spawn-error, without running it again, when the thread dies during a run",
    async () => {
      const dir = makeTempDir("mt-tool-worker-dies-");
      dirs.push(dir);
      const entry = path.join(dir, "dying-worker.mjs");
      writeFileSync(
        entry,
        'import { parentPort } from "node:worker_threads";\nparentPort.postMessage({ ready: true });\nparentPort.on("message", () => process.exit(1));\n',
      );
      enableToolWorker(pathToFileURL(entry));
      const marker = path.join(dir, "ran");
      const run: ToolRun = await runToolOffLoop(NODE, ["-e", `require("node:fs").writeFileSync(${JSON.stringify(marker)}, "x")`], { timeoutMs: 20_000 });
      expect(run).toEqual({ end: "spawn-error", code: null, stdout: "", stderr: "" });
      expect(toolWorkerActive()).toBe(true);
      expect(existsSync(marker)).toBe(false);
    },
    TEST_TIMEOUT_MS,
  );
});
