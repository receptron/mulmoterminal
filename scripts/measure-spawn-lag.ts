// How long starting processes holds up the server's main thread, with them started there and on the
// tool thread (#3801). Run it on the machine that is slow, while it is slow:
//   node --import tsx scripts/measure-spawn-lag.ts [burst size] [a git repository]
// Each round starts a burst of `git status` at once, as a grid of cells polling together does.
import { monitorEventLoopDelay, performance } from "node:perf_hooks";
import { runTool, type ToolRun, type ToolRunOptions } from "../server/git/run-tool.js";
import { disableToolWorker, enableToolWorker, runToolOffLoop } from "../server/git/run-tool-off-loop.js";

type Runner = (bin: string, args: string[], opts: ToolRunOptions) => Promise<ToolRun>;
interface Round {
  startMs: number;
  stallMs: number;
}

const DEFAULT_BURST = 60;
const ROUNDS = 5;
const SETTLE_MS = 20;
const RUN_TIMEOUT_MS = 60_000;
const NS_PER_MS = 1e6;
const burstSize = Number(process.argv[2] ?? DEFAULT_BURST);
const repo = process.argv[3] ?? process.cwd();

const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

// The pauses around the burst give the delay monitor a tick on each side, or a stall that starts
// the measurement is never sampled.
async function round(run: Runner): Promise<Round> {
  const delay = monitorEventLoopDelay({ resolution: 1 });
  delay.enable();
  await pause(SETTLE_MS);
  const startedAt = performance.now();
  const runs = Promise.all(
    Array.from({ length: burstSize }, () => run("git", ["-C", repo, "status", "--porcelain=v2", "--branch"], { timeoutMs: RUN_TIMEOUT_MS })),
  );
  const startMs = performance.now() - startedAt;
  await runs;
  await pause(SETTLE_MS);
  delay.disable();
  return { startMs, stallMs: delay.max / NS_PER_MS };
}

const show = (label: string, rounds: Round[]): string =>
  `  ${label}: start ${rounds.map((r) => r.startMs.toFixed(1)).join(" ")} | longest stall ${rounds.map((r) => r.stallMs.toFixed(1)).join(" ")}`;

async function main(): Promise<void> {
  enableToolWorker();
  await runToolOffLoop("git", ["--version"], { timeoutMs: RUN_TIMEOUT_MS });
  const here: Round[] = [];
  const there: Round[] = [];
  for (let n = 0; n < ROUNDS; n++) {
    here.push(await round(runTool));
    there.push(await round(runToolOffLoop));
  }
  await disableToolWorker();
  console.log(`${burstSize} x git status at once, ms per round (${repo})`);
  console.log(show("main thread", here));
  console.log(show("tool thread", there));
}

await main();
