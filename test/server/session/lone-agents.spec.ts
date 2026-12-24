// @vitest-environment node
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { canonicalPath } from "../../../server/infra/fs/canonical-path.js";
import { takeScratchHome } from "../../support/scratchHome.js";

let scratch: ReturnType<typeof takeScratchHome>;
beforeEach(() => {
  scratch = takeScratchHome("mt-lone-");
});
afterEach(() => {
  vi.restoreAllMocks();
  scratch.release();
});

/** A server that starts now on that home. */
async function server() {
  vi.resetModules();
  const { MULMOTERMINAL_HOME } = await import("../../../server/config/env.js");
  const lone = await import("../../../server/session/lone-agents.js");
  mkdirSync(MULMOTERMINAL_HOME, { recursive: true });
  lone.keepLoneAgents();
  const fileOf = (): string => path.join(MULMOTERMINAL_HOME, readdirSync(MULMOTERMINAL_HOME).find((name) => name.startsWith("lone-agents")) ?? "none");
  return { ...lone, fileOf };
}

it("knows those of the server before it at once, and is on disk before the agent is started", async () => {
  const first = await server();
  await first.noteLoneAgent("own", "/wt/7");
  expect(JSON.parse(readFileSync(first.fileOf(), "utf8"))).toEqual([{ session: "own", dir: canonicalPath("/wt/7") }]);
  const second = await server();
  expect(second.loneAgentsIn("/wt/7", "old")).toEqual(["own"]);
  expect([second.loneAgentsIn("/wt/7", "own"), second.loneAgentsIn("/wt/8", "old"), second.loneAgentsIn("/wt/7/server", "old")]).toEqual([[], [], []]);
  await second.noteLoneAgent("next", "/wt/7");
  expect((await server()).loneAgentsIn("/wt/7", "old")).toEqual(["own", "next"]);
});

it("starts nothing that it could not write down", async () => {
  const { keepLoneAgents, loneAgentsIn } = await server();
  const { startAlone } = await import("../../../server/session/alone-in-dir.js");
  const { MULMOTERMINAL_HOME } = await import("../../../server/config/env.js");
  keepLoneAgents();
  // A file where its folder should be.
  rmSync(MULMOTERMINAL_HOME, { recursive: true });
  writeFileSync(MULMOTERMINAL_HOME, "");
  const start = vi.fn(async () => undefined);
  await expect(startAlone("own", "/wt/7", start)).rejects.toThrow();
  expect(start).not.toHaveBeenCalled();
  expect(loneAgentsIn("/wt/7", "old")).toEqual([]);
});

it("goes on with its own when the file is damaged", async () => {
  const first = await server();
  await first.noteLoneAgent("own", "/wt/7");
  writeFileSync(first.fileOf(), "[{");
  const told = vi.spyOn(console, "error").mockImplementation(() => undefined);
  const second = await server();
  expect(told).toHaveBeenCalled();
  expect(second.loneAgentsIn("/wt/7", "old")).toEqual([]);
  await second.noteLoneAgent("next", "/wt/7");
  expect(second.loneAgentsIn("/wt/7", "old")).toEqual(["next"]);
});
