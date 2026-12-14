// @vitest-environment node
import { describe, it, expect } from "vitest";
import { scheduledSpawnOptions } from "../../../../server/session/scheduled/scheduled-spawn-options.js";

describe("scheduledSpawnOptions", () => {
  it("starts in the given directory, a project's skill's", () => {
    expect(scheduledSpawnOptions("/news", { cwd: "/work/alpha" })).toEqual({ initialPrompt: "/news", cwd: "/work/alpha" });
  });

  it("names no directory when none is given, so the chat starts where claude cells do", () => {
    expect(scheduledSpawnOptions("/news")).toEqual({ initialPrompt: "/news" });
    expect(scheduledSpawnOptions("/news", {})).toEqual({ initialPrompt: "/news" });
    expect(scheduledSpawnOptions("/news", { cwd: undefined })).toEqual({ initialPrompt: "/news" });
    expect("cwd" in scheduledSpawnOptions("/news", { cwd: undefined })).toBe(false);
  });
});
