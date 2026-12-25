// @vitest-environment node
import { describe, expect, it, vi } from "vitest";

const answer = vi.hoisted(() => ({ status: 0 as number | null, stderr: "" }));
vi.mock("../../../../server/infra/process/spawnCapture.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../../server/infra/process/spawnCapture.js")>()),
  spawnCapture: () => ({ ...answer, stdout: "" }),
}));
const { tmuxHasSession, tmuxSessionIsAlive } = await import("../../../../server/infra/process/tmux.js");

const ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1";

describe("tmuxSessionIsAlive", () => {
  it.each([
    ["one that is there", 0, "", true],
    ["one that is not", 1, "can't find session: mt-x", false],
    ["no server", 1, "no server running on /tmp/x", false],
    ["psmux, which says no in other words or none", 1, "", false],
    ["a call that took too long", null, "", null],
    ["a client that could not run", 127, "error while loading shared libraries", null],
  ])("reads %s", (_what, status, stderr, isAlive) => {
    Object.assign(answer, { status, stderr });
    expect([tmuxSessionIsAlive(ID), tmuxHasSession(ID)]).toEqual([isAlive, isAlive === true]);
  });
});
