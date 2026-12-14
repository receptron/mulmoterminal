import { describe, it, expect } from "vitest";
import { turnEnded, replyStatus } from "../../../src/composables/replyFilesRefresh";
import type { AttentionStatus } from "../../../src/components/attentionStatus";

const ALL: (AttentionStatus | null)[] = ["working", "done", "blocked", "idle", null];

describe("a turn ending", () => {
  it.each(ALL.flatMap((before) => ALL.map((after) => [before, after] as const)))("%s -> %s", (before, after) => {
    expect(turnEnded(before, after)).toBe(before === "working" && after !== "working");
  });
});

describe("the status the strip watches", () => {
  it("reads a cell whose answer is in and only background work runs as idle", () => {
    expect(replyStatus({ status: "working", inBackground: true })).toBe("idle");
    expect(replyStatus({ status: "working", inBackground: false })).toBe("working");
    expect(replyStatus({ status: "done", inBackground: true })).toBe("done");
    expect(replyStatus(undefined)).toBeNull();
  });

  it("so a turn that leaves background work behind still ends", () => {
    expect(turnEnded("working", replyStatus({ status: "working", inBackground: true }))).toBe(true);
  });
});
