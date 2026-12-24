// @vitest-environment node
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { workspaceDir } from "../../../server/config/workspace-dir.js";

const HOME = path.resolve("/home/me");
const PROJECT = path.resolve("/home/me/project");

describe("workspaceDir", () => {
  it.each([
    ["as it is", PROJECT],
    ["without a separator at its end", `${PROJECT}${path.sep}`],
    ["without dot segments", [PROJECT, "sub", "..", "."].join(path.sep)],
  ])("answers an absolute directory %s", (_how, given) => {
    expect(workspaceDir(given, HOME)).toBe(PROJECT);
  });

  it("keeps a filesystem root and a relative directory as they are", () => {
    const { root } = path.parse(PROJECT);
    expect(workspaceDir(root, HOME)).toBe(root);
    expect(workspaceDir("project/", HOME)).toBe("project/");
  });

  it.each([[undefined], [""]])("is under the home directory when none is given: %j", (given) => {
    expect(workspaceDir(given, HOME)).toBe(path.join(HOME, "mulmoclaude"));
  });
});

describe("CLAUDE_CWD", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it("is the workspace in that spelling", async () => {
    vi.stubEnv("CLAUDE_CWD", `${PROJECT}${path.sep}`);
    vi.resetModules();
    const { CLAUDE_CWD } = await import("../../../server/config/env.js");
    expect(CLAUDE_CWD).toBe(PROJECT);
  });
});
