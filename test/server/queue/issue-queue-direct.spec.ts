// @vitest-environment node
// A start that is asked for directly, of an issue the queue knows (#4308).
import { beforeEach, describe, expect, it } from "vitest";
import { USER, INSIDE, ask, world, spawn, showAgain, watched, startedBy, startedIssues, saved, settled, looked, restart, newWorld } from "./queue-world.js";

beforeEach(newWorld);

describe("a start that somebody else asks for", () => {
  it("does not count its failure against the queue, whichever agent it is for", async () => {
    world.limit = 0;
    await world.queue.add(ask(7), USER);
    await settled();
    world.limit = 1;
    const waiting = structuredClone(saved()[0]);
    spawn.mockRejectedValueOnce(new Error("codex refused"));
    expect(await world.starter.start({ ...ask(7), agent: "codex" }, USER)).toContain("codex refused");
    expect(saved()[0]).toEqual(waiting);
    spawn.mockRejectedValueOnce(new Error("claude refused"));
    await world.starter.start(ask(7), USER);
    expect(saved()[0]).toEqual(waiting);
  });

  it.each<[string, () => Promise<void>]>([
    [
      "start-failed",
      async () => {
        [world.limit, world.failure] = [1, "no worktree could be cut"];
        await world.queue.add(ask(7), USER);
        for (let pass = 0; pass < 3; pass += 1) await settled();
      },
    ],
    [
      "session-ended",
      async () => {
        const { session } = await startedBy(ask(7), USER);
        world.running.delete(session);
        await watched();
      },
    ],
    [
      "done",
      async () => {
        await startedBy(ask(7), USER);
        world.pr = { number: 3, state: "MERGED" };
        await watched();
      },
    ],
  ])("leaves one that is %s as it was when it fails", async (standsAt, given) => {
    await given();
    const before = structuredClone(saved());
    expect(before).toMatchObject([standsAt === "done" ? { state: "done" } : { state: "held", held: standsAt }]);
    spawn.mockClear();
    world.failure = "no worktree this time";
    expect(await world.starter.start(ask(7), USER)).toContain("no worktree this time");
    expect(saved()).toEqual(before);
    world.failure = null;
    restart();
    await looked();
    expect(saved()).toEqual(before);
    expect(spawn).not.toHaveBeenCalled();
  });

  it("is for the agent that was asked for, also when the issue waits for another, and after a restart", async () => {
    world.limit = 0;
    await world.queue.add(ask(7), USER);
    await settled();
    world.limit = 1;
    expect(await world.starter.start({ ...ask(7), agent: "codex" }, USER)).toMatchObject({ agent: "codex" });
    expect(spawn.mock.calls.map(([agent]) => agent)).toEqual(["codex"]);
    expect(saved()).toMatchObject([{ state: "running", agent: "codex" }]);
    restart();
    await looked();
    expect(world.sessions.get("s-7")).toMatchObject({ agent: "codex" });
    expect(showAgain).toHaveBeenLastCalledWith(expect.objectContaining({ session: "s-7" }), "codex");
  });

  it.each([
    ["", () => undefined],
    [", also after a restart", restart],
  ])("of one that is done is new work, with no say over what was written before it%s", async (_when, first) => {
    world.limit = 3;
    await startedBy(ask(7), USER);
    world.pr = { number: 3, state: "MERGED" };
    await watched();
    expect(saved()).toMatchObject([{ state: "done" }]);
    world.pr = null;
    world.facts.set(8, { ...INSIDE, createdAtMs: world.now + 1000 });
    world.now += 5000;
    const { session } = await startedBy(ask(7), USER);
    first();
    await looked();
    expect(await world.queue.add(ask(8), session)).toContain("older than your work");
    expect(await world.starter.start(ask(8), session)).toContain("older than your work");
  });

  it("does not go by an approval that was given for work that is done", async () => {
    await startedBy(ask(7), USER);
    world.pr = { number: 3, state: "MERGED" };
    await watched();
    world.disk = saved().map((item) => ({ ...item, isApproved: true }));
    world.facts.set(7, { ...INSIDE, isFromInside: false });
    restart();
    await looked();
    spawn.mockClear();
    expect(await world.starter.start(ask(7), "helper")).toContain("o/r#7");
    expect(spawn).not.toHaveBeenCalled();
  });

  it("does not take an issue's place in the queue for the user's approval, once its author is an outsider", async () => {
    world.limit = 0;
    await world.queue.add(ask(7), USER);
    await settled();
    world.facts.set(7, { ...INSIDE, isFromInside: false });
    world.limit = 1;
    expect(await world.starter.start(ask(7), "helper")).toContain("somebody outside");
    expect(spawn).not.toHaveBeenCalled();
    expect(saved()[0]).toMatchObject({ state: "queued", isApproved: false });
  });

  it.each([
    ["is from outside, though the one of that number beside the implementer's is not", "b/two#8", false],
    ["is from inside, though the one of that number beside the implementer's is not", "a/one#8", true],
  ])("goes by the repository that is asked for: its issue %s", async (_what, outside, starts) => {
    world.limit = 3;
    await startedBy(ask(7, "a/one"), USER);
    world.factsIn.set(outside, { ...INSIDE, isFromInside: false, createdAtMs: world.now + 1000 });
    world.facts.set(8, { ...INSIDE, createdAtMs: world.now + 1000 });
    spawn.mockClear();
    const said = await world.starter.start(ask(8, "b/two"), "s-7");
    expect(typeof said === "string" ? said : "started").toContain(starts ? "started" : "somebody outside");
    expect(startedIssues()).toEqual(starts ? [8] : []);
    world.facts.set(9, { ...INSIDE, createdAtMs: world.now + 1000 });
    world.factsIn.set(outside.replace("#8", "#9"), { ...INSIDE, isFromInside: false, createdAtMs: world.now + 1000 });
    await world.queue.add(ask(9, "b/two"), "s-7");
    await settled();
    expect(startedIssues()).toEqual(starts ? [8, 9] : []);
    expect(saved().find(({ issue }) => issue === 9)).toMatchObject(starts ? { state: "running" } : { state: "held", held: "outsider" });
  });
});

describe("an implementer whose issue waited in the queue first", () => {
  const WAITED_MS = 60_000;

  beforeEach(async () => {
    world.limit = 0;
    await world.queue.add(ask(7), USER);
    await settled();
    world.facts.set(8, { ...INSIDE, createdAtMs: world.now + WAITED_MS / 2 });
    world.now += WAITED_MS;
    world.facts.set(9, { ...INSIDE, createdAtMs: world.now + 1000 });
    world.limit = 3;
    await settled();
    expect(startedIssues()).toEqual([7]);
    spawn.mockClear();
  });

  it.each([
    ["", () => undefined],
    [", also after a restart", restart],
  ])("brings in only what was written after its work began, not since it was queued%s", async (_when, first) => {
    first();
    await looked();
    expect(await world.queue.add(ask(8), "s-7")).toContain("older than your work");
    expect(await world.starter.start(ask(8), "s-7")).toContain("older than your work");
    expect(startedIssues()).toEqual([]);
    expect(await world.queue.add(ask(9), "s-7")).toContain("is in the queue");
    await settled();
  });
});
