// @vitest-environment node
import { expect, it } from "vitest";
import { spawnCapture } from "../../../../server/infra/process/spawnCapture";

const ENDS_ITSELF = "process.on('SIGTERM', () => process.exit(3)); setInterval(() => {}, 1000)";

it("says that it stopped waiting, whatever status the program ended with", () => {
  expect(spawnCapture(process.execPath, ["-e", ENDS_ITSELF], { timeoutMs: 1500 })).toMatchObject({ timedOut: true });
  expect(spawnCapture(process.execPath, ["-e", "process.exit(3)"])).toEqual({ status: 3, stdout: "", stderr: "" });
});
