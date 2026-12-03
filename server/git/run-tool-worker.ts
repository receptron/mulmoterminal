// The thread that starts git for the server (#3801). Starting a process blocks the thread that asks
// for it, and on Windows under load that took up to a second per process — on the main thread it
// held back every keystroke behind the git-status polls. Here it holds back only other git runs.
import { parentPort } from "node:worker_threads";
import { runTool } from "./run-tool.js";
import { isToolWorkerRequest, type ToolWorkerReply, type ToolWorkerRequest } from "./tool-worker-protocol.js";

const cancels = new Map<number, AbortController>();

async function run(request: Extract<ToolWorkerRequest, { kind: "run" }>): Promise<void> {
  const controller = new AbortController();
  cancels.set(request.id, controller);
  try {
    const result = await runTool(request.bin, request.args, { ...request.opts, signal: controller.signal });
    const reply: ToolWorkerReply = { id: request.id, run: result };
    parentPort?.postMessage(reply);
  } finally {
    cancels.delete(request.id);
  }
}

parentPort?.on("message", (message: unknown) => {
  if (!isToolWorkerRequest(message)) return;
  if (message.kind === "cancel") cancels.get(message.id)?.abort();
  else void run(message);
});

// Says the thread is up. A run sent before this is still queued unread, so the caller may run it
// itself if the thread fails to start; after it, a failure may have interrupted a run.
parentPort?.postMessage({ ready: true });
