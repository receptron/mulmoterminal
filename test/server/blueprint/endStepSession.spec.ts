// @vitest-environment node
// A step's agent can ask the user (#4229), and nobody closes its cell: both ways a build ends one drop what it asked.
import { expect, it, vi } from "vitest";
import type { BlueprintExecutor, ExecutorDeps } from "../../../server/blueprint/executor.js";

const done = vi.hoisted((): string[] => []);
const wired = vi.hoisted((): { deps: ExecutorDeps | null; orphan: ((id: string) => void) | null } => ({ deps: null, orphan: null }));
vi.mock("node:fs/promises", async (original) => ({ ...(await original<object>()), mkdir: async () => undefined }));
vi.mock("../../../server/blueprint/executorLock.js", async (original) => ({
  ...(await original<object>()),
  acquireLock: async () => ({ kind: "acquired" }),
  confirmLock: async () => ({ kind: "acquired" }),
}));
vi.mock("../../../server/infra/process/tmux.js", async (original) => ({
  ...(await original<object>()),
  tmuxHasSession: () => true,
  tmuxKill: (id: string) => {
    done.push(`killed ${id}`);
    return "ended";
  },
}));
vi.mock("../../../server/session/registry.js", async (original) => ({
  ...(await original<object>()),
  markSessionPlaced: (id: string) => done.push(`placed ${id}`),
}));
vi.mock("../../../server/session/asked/asked-on-host.js", async (original) => ({
  ...(await original<object>()),
  forgetQuestionOf: (id: string) => done.push(`forgot ${id}`),
}));
vi.mock("../../../server/blueprint/executor.js", async (original) => ({
  ...(await original<object>()),
  createExecutor: (deps: ExecutorDeps): Pick<BlueprintExecutor, "recover"> => {
    wired.deps = deps;
    return {
      recover: async (endOrphan) => {
        wired.orphan = endOrphan;
      },
    };
  },
}));
const { default: express } = await import("express");
const { mountBlueprints } = await import("../../../server/blueprint/wiring.js");

it("drops the question of a step that ends, and of one an earlier server left", async () => {
  mountBlueprints(
    express(),
    () => undefined,
    (id) => done.push(`reaped ${id}`),
  );
  wired.deps?.closeSession("s1");
  expect(done.splice(0)).toEqual(["placed s1", "reaped s1", "forgot s1"]);
  await vi.waitFor(() => expect(wired.orphan).not.toBeNull(), { timeout: 5000 });
  wired.orphan?.("s2");
  expect(done).toEqual(["placed s2", "killed s2", "forgot s2"]);
});
