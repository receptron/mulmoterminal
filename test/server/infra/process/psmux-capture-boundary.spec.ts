// @vitest-environment node
//
// What the real capture hands the psmux verdict (#4187): a child OUR timeout ended must never read
// as a silent server, whatever it printed first.
import { describe, it, expect } from "vitest";
import { spawnCaptureAsync } from "../../../../server/infra/process/spawnCapture";
import { psmuxReadVerdict } from "../../../../server/infra/process/psmuxUnanswering";

const node = (script: string, timeoutMs = 5_000) => spawnCaptureAsync(process.execPath, ["-e", script], { timeoutMs });

describe("the capture boundary of psmuxReadVerdict", () => {
  it("reads a child our timeout ended as unknown, even when it printed psmux's lost-reply error", async () => {
    const read = await node("process.stderr.write('no reply from server'); setTimeout(() => {}, 10000)", 300);
    expect(read.timedOut).toBe(true);
    expect(psmuxReadVerdict(read, "mt-a")).toBe("unknown");
  });

  it("reads a completed child that printed psmux's lost-reply error as silent", async () => {
    const read = await node("process.stderr.write('psmux: no reply from server'); process.exit(1)");
    expect(read.timedOut).toBeUndefined();
    expect(psmuxReadVerdict(read, "mt-a")).toBe("silent");
  });

  it("reads a completed child that printed nothing at exit 0 as silent, and its name as an answer", async () => {
    expect(psmuxReadVerdict(await node(""), "mt-a")).toBe("silent");
    expect(psmuxReadVerdict(await node("process.stdout.write('mt-a\\n')"), "mt-a")).toBe("answered");
  });
});
