// @vitest-environment node
import { describe, it, expect, inject } from "vitest";
import os from "node:os";
import path from "node:path";
import { DROPS_ROOT } from "../../server/session/session-drops.js";
import { FOLDER_OVERRIDES, useSpecHome } from "./spec-home.js";
import { makeTempDir } from "./tempDir.js";

describe("useSpecHome", () => {
  it("gives another home each time, and one temp folder, both in the folder of the run", () => {
    const run = makeTempDir("mt-run-");
    const [one, other] = [useSpecHome({}, run), useSpecHome({}, run)];
    expect(one.home).not.toBe(other.home);
    expect(one.temp).toBe(other.temp);
    expect([one.home, one.temp].map(path.dirname)).toEqual([run, run]);
  });

  it("drops every variable that names a folder outside the home, and no other", () => {
    expect(FOLDER_OVERRIDES).toEqual(expect.arrayContaining(["CLAUDE_CONFIG_DIR", "CODEX_HOME", "CLAUDE_CWD"]));
    const env: NodeJS.ProcessEnv = Object.fromEntries([...FOLDER_OVERRIDES, "PATH"].map((name) => [name, "/elsewhere"]));
    const { home, temp } = useSpecHome(env, makeTempDir("mt-run-"));
    expect(env).toEqual({ PATH: "/elsewhere", HOME: home, USERPROFILE: home, TEMP: temp, TMP: temp, TMPDIR: temp });
  });

  it("puts what a server keeps in the temp folder into the folder of the run", () => {
    expect(path.dirname(DROPS_ROOT)).toBe(path.join(inject("specHomes"), "t"));
    expect(path.dirname(os.tmpdir())).toBe(inject("specHomes"));
  });
});
