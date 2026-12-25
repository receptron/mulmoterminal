// @vitest-environment node
import { expect, it } from "vitest";
import { spawnCapture, spawnCaptureAsync } from "../../../../server/infra/process/spawnCapture";

it("tells a program that never started from one that was ended", () => {
  expect(spawnCapture("/nowhere/no-such-program", [], { input: "x" })).toMatchObject({ status: null, notStarted: true });
  expect(spawnCapture(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { timeoutMs: 1000 })).not.toHaveProperty("notStarted");
  expect(spawnCapture(process.execPath, ["-e", "process.exit(3)"])).toEqual({ status: 3, stdout: "", stderr: "" });
});

it("returns more than Node's default only to a caller that asks for more", async () => {
  const twoMegabytes = ["-e", "process.stdout.write('x'.repeat(2 * 1024 * 1024))"];
  expect((await spawnCaptureAsync(process.execPath, twoMegabytes)).status).not.toBe(0);
  const whole = await spawnCaptureAsync(process.execPath, twoMegabytes, { maxBytes: 4 * 1024 * 1024 });
  expect([whole.status, whole.stdout.length]).toEqual([0, 2 * 1024 * 1024]);
});
