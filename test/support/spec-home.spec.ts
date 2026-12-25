// @vitest-environment node
import { describe, it, expect, inject, vi } from "vitest";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { TERMINAL_AGENTS } from "../../common/sessionAgent.js";
import { agentHomeEnvVar } from "../../server/agents/agent-homes.js";
import { DROPS_ROOT } from "../../server/session/session-drops.js";
import { dropFolderOverrides, dropsOf, makeDrops, makeSpecHome, removeSpecHomes } from "./spec-home.js";
import { makeTempDir } from "./tempDir.js";

describe("a spec's home", () => {
  it("is another one each time, with the folder for its dropped files where a server looks for it", () => {
    const homes = makeTempDir("mt-spec-home-");
    const [one, other] = [makeSpecHome(homes), makeSpecHome(homes)];
    expect(one).not.toBe(other);
    expect([one, other].map((home) => existsSync(dropsOf(home)))).toEqual([true, true]);
    expect(dropsOf(os.homedir())).toBe(DROPS_ROOT);
    expect(existsSync(path.join(inject("specHomes"), "drops", path.basename(DROPS_ROOT)))).toBe(true);
    removeSpecHomes(homes);
    expect([homes, dropsOf(one), dropsOf(other)].map((dir) => existsSync(dir))).toEqual([false, false, false]);
  });

  it("does not take over a folder that was there, or remove it", () => {
    const homes = makeTempDir("mt-spec-home-");
    const home = path.join(homes, "home-taken");
    const kept = path.join(dropsOf(home), "kept");
    mkdirSync(dropsOf(home));
    writeFileSync(kept, "");
    expect(() => makeDrops(homes, home)).toThrow("EEXIST");
    removeSpecHomes(homes);
    expect([existsSync(homes), existsSync(kept)]).toEqual([false, true]);
    rmSync(dropsOf(home), { recursive: true });
  });

  it("is removed with the others when one cannot be", () => {
    const homes = makeTempDir("mt-spec-home-");
    const drops = [makeSpecHome(homes), makeSpecHome(homes)].map(dropsOf);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const asked: string[] = [];
    removeSpecHomes(homes, (dir) => {
      asked.push(dir);
      if (asked.length === 1) throw new Error("EBUSY");
    });
    expect(asked.toSorted()).toEqual([...drops, homes].toSorted());
    expect(asked.at(-1)).toBe(homes);
    expect(warn).toHaveBeenCalledOnce();
    warn.mockRestore();
    removeSpecHomes(homes);
  });

  it("is refused where it is not told apart from the account's own", () => {
    expect(() => dropsOf(os.userInfo().homedir)).toThrow("not told apart");
  });
});

it("drops every variable that names a folder outside the home, and no other", () => {
  const names = ["MULMOTERMINAL_HOME", ...TERMINAL_AGENTS.map(agentHomeEnvVar)].filter((name) => name !== null);
  expect(names).toContain("CLAUDE_CONFIG_DIR");
  const env = Object.fromEntries([...names, "PATH"].map((name) => [name, "/elsewhere"]));
  dropFolderOverrides(env);
  expect(env).toEqual({ PATH: "/elsewhere" });
});
