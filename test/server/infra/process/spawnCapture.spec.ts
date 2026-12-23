// @vitest-environment node
import { expect, it } from "vitest";
import { spawnCapture } from "../../../../server/infra/process/spawnCapture";

it("tells a program that never started from one that was ended", () => {
  expect(spawnCapture("/nowhere/no-such-program", [], { input: "x" })).toMatchObject({ status: null, notStarted: true });
  expect(spawnCapture(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { timeoutMs: 1000 })).not.toHaveProperty("notStarted");
  expect(spawnCapture(process.execPath, ["-e", "process.exit(3)"])).toEqual({ status: 3, stdout: "", stderr: "" });
});
