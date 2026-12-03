// `runTool` on a thread of its own, so starting a process never blocks the main thread that relays
// keystrokes (#3801). Off until the server turns it on: the specs mock `node:child_process`, which a
// separate thread would not see.
//
// A thread that never comes up is not retried: every run from then on happens here, as before. One
// that fails after coming up may have been in the middle of a run, which is not repeated — a git
// command can write — but answered as `spawn-error`, the answer that already means "no result came
// back". The next run starts a fresh thread.
import { Worker } from "node:worker_threads";
import { isRecord } from "../../common/isRecord.js";
import { runTool, type ToolRun, type ToolRunOptions } from "./run-tool.js";
import { isToolWorkerReply, type ToolWorkerRequest } from "./tool-worker-protocol.js";
import { workerExecArgv } from "../infra/process/worker-exec-argv.js";

interface Pending {
  bin: string;
  args: string[];
  opts: ToolRunOptions;
  resolve: (run: ToolRun) => void;
}

interface Running {
  worker: Worker;
  ready: boolean;
  pending: Map<number, Pending>;
}

const DEFAULT_ENTRY = new URL("./run-tool-worker.js", import.meta.url);
const NO_RESULT: ToolRun = { end: "spawn-error", code: null, stdout: "", stderr: "" };

const state: { enabled: boolean; broken: boolean; entry: URL; current: Running | null; nextId: number } = {
  enabled: false,
  broken: false,
  entry: DEFAULT_ENTRY,
  current: null,
  nextId: 0,
};

/** Start git and the other tools on their own thread from now on. `entry` is for specs. */
export function enableToolWorker(entry: URL = DEFAULT_ENTRY): void {
  Object.assign(state, { enabled: true, broken: false, entry });
}

/** Stop the thread and go back to running here; for specs and shutdown. */
export async function disableToolWorker(): Promise<void> {
  const running = state.current;
  Object.assign(state, { enabled: false, broken: false, current: null });
  if (running) await running.worker.terminate();
}

/** Whether a thread is up and has said so. For specs and diagnostics. */
export const toolWorkerReady = (): boolean => state.current?.ready === true;

/** Whether runs go to the thread: on, and it has not failed to start. For specs and diagnostics. */
export const toolWorkerActive = (): boolean => state.enabled && !state.broken;

async function runHere(call: Pending): Promise<void> {
  call.resolve(await runTool(call.bin, call.args, call.opts));
}

function failed(running: Running): void {
  if (state.current === running) state.current = null;
  const pending = [...running.pending.values()];
  running.pending.clear();
  if (!running.ready) {
    if (!state.broken) console.warn("[tool-worker] the tool thread did not start; git, gh and glab run on the main thread");
    state.broken = true;
    pending.forEach((call) => void runHere(call));
  } else pending.forEach((call) => call.resolve({ ...NO_RESULT }));
}

function onMessage(running: Running, message: unknown): void {
  if (isRecord(message) && message.ready === true) {
    running.ready = true;
    return;
  }
  if (!isToolWorkerReply(message)) return;
  const call = running.pending.get(message.id);
  running.pending.delete(message.id);
  call?.resolve(message.run);
}

function start(): Running {
  const worker = new Worker(state.entry, { execArgv: workerExecArgv(state.entry) });
  const running: Running = { worker, ready: false, pending: new Map() };
  worker.unref();
  worker.on("message", (message: unknown) => onMessage(running, message));
  worker.on("error", () => failed(running));
  worker.on("exit", () => failed(running));
  return running;
}

function send(running: Running, request: ToolWorkerRequest): void {
  running.worker.postMessage(request);
}

function runOnThread(bin: string, args: string[], opts: ToolRunOptions): Promise<ToolRun> {
  const running = (state.current ??= start());
  const id = ++state.nextId;
  const { signal, ...plain } = opts;
  return new Promise((resolve) => {
    const onAbort = (): void => send(running, { kind: "cancel", id });
    const settle = (run: ToolRun): void => {
      signal?.removeEventListener("abort", onAbort);
      resolve(run);
    };
    running.pending.set(id, { bin, args, opts, resolve: settle });
    signal?.addEventListener("abort", onAbort, { once: true });
    send(running, { kind: "run", id, bin, args, opts: plain });
  });
}

/** `runTool`, on the thread when it is on. Never rejects, as `runTool` never does. */
export function runToolOffLoop(bin: string, args: string[], opts: ToolRunOptions): Promise<ToolRun> {
  if (!toolWorkerActive()) return runTool(bin, args, opts);
  if (opts.signal?.aborted) return Promise.resolve({ end: "abort", code: null, stdout: "", stderr: "" });
  return runOnThread(bin, args, opts);
}
