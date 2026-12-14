// @vitest-environment node
import { describe, it, expect } from "vitest";

import { overflowIndexes, type TrimmableCall } from "../../../server/session/tool-call-trim.js";

const done = (agentId?: string): TrimmableCall => ({ status: "completed", ...(agentId ? { agentId } : {}) });
const running = (agentId?: string): TrimmableCall => ({ status: "running", ...(agentId ? { agentId } : {}) });

describe("overflowIndexes", () => {
  it("drops nothing at or under the limit", () => {
    expect(overflowIndexes([], 2)).toEqual([]);
    expect(overflowIndexes([done(), done()], 2)).toEqual([]);
  });

  it("drops the oldest first", () => {
    expect(overflowIndexes([done(), done(), done(), done()], 2)).toEqual([0, 1]);
  });

  // The dialog a session waits on is its agent's latest call while it runs (lastCallOf).
  it("skips each agent's latest call while it runs", () => {
    expect(overflowIndexes([running(), done("a"), done("a"), running("a")], 2)).toEqual([1, 2]);
    expect(overflowIndexes([done("a"), running("b"), done("a"), done("a")], 2)).toEqual([0, 2]);
  });

  it("drops an agent's latest call once it has finished, and an older running one", () => {
    expect(overflowIndexes([done(), done("a"), done("a")], 2)).toEqual([0]);
    expect(overflowIndexes([running(), running(), done("a")], 2)).toEqual([0]);
  });

  it("gives way rather than drop a held call when held calls alone pass the limit", () => {
    expect(overflowIndexes([running(), running("a"), running("b")], 2)).toEqual([]);
    expect(overflowIndexes([done(), running(), running("a"), running("b")], 2)).toEqual([0]);
  });
});
