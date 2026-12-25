// @vitest-environment node
import { beforeEach, expect, it, vi } from "vitest";

const envs = vi.hoisted(() => [] as (NodeJS.ProcessEnv | undefined)[]);
vi.mock("../../../../server/infra/process/spawnCapture.js", () => ({
  spawnCaptureAsync: async (_file: string, _args: string[], options: { env?: NodeJS.ProcessEnv } = {}) => {
    envs.push(options.env);
    return { status: 0, stdout: "", stderr: "" };
  },
}));
const { listProcessDetails } = await import("../../../../server/infra/process/process-list.js");

beforeEach(() => {
  envs.length = 0;
  vi.stubEnv("TZ", "Asia/Tokyo");
});

it("asks for the starts in the local time zone, or in the one that is given", async () => {
  await listProcessDetails();
  await listProcessDetails({ TZ: "UTC0" });
  expect(envs.map((env) => [env?.TZ, env?.LC_ALL])).toEqual([
    ["Asia/Tokyo", "C"],
    ["UTC0", "C"],
  ]);
});
