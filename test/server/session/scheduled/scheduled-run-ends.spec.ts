// @vitest-environment node
import { describe, it, expect, vi } from "vitest";
import { findScheduledRunsWithSessionGone, scheduledRunsWithSessionGone } from "../../../../server/session/scheduled/scheduled-run-ends.js";

const live = (ids: string[]) => (id: string) => ids.includes(id);

describe("scheduledRunsWithSessionGone", () => {
  it("files a clientless run whose session tmux no longer holds", () => {
    expect(scheduledRunsWithSessionGone(["a", "b"], live([]), ["b"])).toEqual(["a"]);
  });

  it("files nothing for a session tmux still holds, as after a kill it refused", () => {
    expect(scheduledRunsWithSessionGone(["a"], live([]), ["a", "other"])).toEqual([]);
  });

  it("files nothing when tmux could not be asked", () => {
    expect(scheduledRunsWithSessionGone(["a"], live([]), null)).toEqual([]);
  });

  it("files nothing for a run with a live PTY entry", () => {
    expect(scheduledRunsWithSessionGone(["a"], live(["a"]), [])).toEqual([]);
  });

  it("files only the clientless ones among live and held runs", () => {
    expect(scheduledRunsWithSessionGone(new Set(["live", "held", "gone"]), live(["live"]), ["held", "live"])).toEqual(["gone"]);
  });
});

describe("findScheduledRunsWithSessionGone", () => {
  it("does not ask tmux when every run has a live PTY entry, or there are none", async () => {
    const heldIds = vi.fn(async () => []);
    expect(await findScheduledRunsWithSessionGone(new Set(["a"]), live(["a"]), heldIds)).toEqual([]);
    expect(await findScheduledRunsWithSessionGone(new Set(), live([]), heldIds)).toEqual([]);
    expect(heldIds).not.toHaveBeenCalled();
  });

  it("files a clientless run tmux no longer holds", async () => {
    expect(await findScheduledRunsWithSessionGone(new Set(["a"]), live([]), async () => [])).toEqual(["a"]);
  });

  // Decided after the answer: the run may have regained its client, or been filed and dropped from the
  // set, while tmux was being asked.
  // tmux's answer may have been taken before a run started: that run waits for a later, fresh answer.
  it("does not file a run that joined the set while tmux was being asked", async () => {
    const awaiting = new Set(["a"]);
    const heldIds = async () => {
      awaiting.add("late");
      return ["a"];
    };
    expect(await findScheduledRunsWithSessionGone(awaiting, () => false, heldIds)).toEqual([]);
  });

  it("leaves a run that regained its client or left the set while tmux was asked", async () => {
    const awaiting = new Set(["back", "filed", "gone"]);
    const pty = new Set<string>();
    const heldIds = async () => {
      pty.add("back");
      awaiting.delete("filed");
      return [];
    };
    expect(await findScheduledRunsWithSessionGone(awaiting, (id) => pty.has(id), heldIds)).toEqual(["gone"]);
  });
});
