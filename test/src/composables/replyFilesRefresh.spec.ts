import { describe, it, expect } from "vitest";
import { turnEnded } from "../../../src/composables/replyFilesRefresh";
import type { AttentionStatus } from "../../../src/components/attentionStatus";

const ALL: (AttentionStatus | null)[] = ["working", "done", "blocked", "idle", null];

describe("a turn ending", () => {
  it.each(ALL.flatMap((before) => ALL.map((after) => [before, after] as const)))("%s -> %s", (before, after) => {
    expect(turnEnded(before, after)).toBe(before === "working" && after !== "working");
  });
});
