// @vitest-environment node
//
// The survivor guard asks whether the pane still lives twice: before reading the evidence, and again
// after, since the pane can exit meanwhile. A caller that must not block on tmux hands it an
// asynchronous probe, and then BOTH asks go through that probe and neither reaches the synchronous one.
import { describe, it, expect, vi, beforeEach } from "vitest";

const CODEX_ID = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeee03";
const syncProbe = vi.fn<(id: string, persistent: boolean) => boolean>(() => true);

vi.mock("../../../../server/session/pty/pty-spawn.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../../server/session/pty/pty-spawn.js")>()),
  ptyWouldReattach: (id: string, persistent: boolean) => syncProbe(id, persistent),
}));
vi.mock("../../../../server/session/session-reads.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../../server/session/session-reads.js")>()),
  claudeOnDiskSessionIds: () => new Set<string>(),
}));
vi.mock("../../../../server/session/session-home.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../../server/session/session-home.js")>()),
  codexRolloutExistsAnywhere: (id: string) => id === CODEX_ID,
}));

const { foreignTmuxSurvivorReason } = await import("../../../../server/session/reaping/survivor-agent-guard.js");

beforeEach(() => syncProbe.mockClear());

describe("foreignTmuxSurvivorReason with an asynchronous probe", () => {
  it("asks only the probe, before and after the evidence, when the survivor is another agent's", async () => {
    const probe = vi.fn(() => Promise.resolve(true));
    expect(await foreignTmuxSurvivorReason("claude", CODEX_ID, probe)).toMatch(/codex/);
    expect(probe).toHaveBeenCalledTimes(2);
    expect(syncProbe).not.toHaveBeenCalled();
  });

  it("proceeds when the probe finds no survivor, without reading further", async () => {
    const probe = vi.fn(() => Promise.resolve(false));
    expect(await foreignTmuxSurvivorReason("claude", CODEX_ID, probe)).toBeNull();
    expect(probe).toHaveBeenCalledTimes(1);
    expect(syncProbe).not.toHaveBeenCalled();
  });

  it("proceeds when the pane exited while the evidence was read", async () => {
    const answers = [true, false];
    const probe = vi.fn(() => Promise.resolve(answers.shift() ?? false));
    expect(await foreignTmuxSurvivorReason("claude", CODEX_ID, probe)).toBeNull();
    expect(probe).toHaveBeenCalledTimes(2);
  });
});

describe("foreignTmuxSurvivorReason without one", () => {
  it("asks the synchronous probe, as every existing caller does", async () => {
    expect(await foreignTmuxSurvivorReason("claude", CODEX_ID)).toMatch(/codex/);
    expect(syncProbe).toHaveBeenCalledTimes(2);
    expect(syncProbe).toHaveBeenCalledWith(CODEX_ID, true);
  });
});

describe("foreignTmuxSurvivorReason on the default path", () => {
  // Every existing caller is on this path, and main answers it without an await: a guard that
  // suspended here would let other queued work run before the connection's next step.
  it("settles in the first microtask when no survivor is found", async () => {
    syncProbe.mockReturnValueOnce(false);
    let settled = false;
    void foreignTmuxSurvivorReason("claude", CODEX_ID).then(() => {
      settled = true;
    });
    await Promise.resolve();
    expect(settled).toBe(true);
  });
});
