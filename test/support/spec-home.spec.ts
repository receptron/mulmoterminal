// @vitest-environment node
import { describe, it, expect, inject } from "vitest";
import os from "node:os";
import path from "node:path";
import { TERMINAL_AGENTS } from "../../common/sessionAgent.js";
import { agentHomeEnvVar } from "../../server/agents/agent-homes.js";
import { DROPS_ROOT } from "../../server/session/session-drops.js";
import { useSpecHome } from "./spec-home.js";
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
    // Written out, so that one taken off the list is missed here.
    const ours = ["MULMOTERMINAL_HOME", "CLAUDE_CWD", "MULMOCLAUDE_WORKSPACE_PATH", "XDG_DATA_HOME", "XDG_CONFIG_HOME", "PSMUX_DATA_DIR", "GIT_CONFIG_GLOBAL"];
    const agents = TERMINAL_AGENTS.map(agentHomeEnvVar).filter((name) => name !== null);
    expect(agents).toContain("CLAUDE_CONFIG_DIR");
    const env: NodeJS.ProcessEnv = Object.fromEntries([...ours, ...agents, "PATH"].map((name) => [name, "/elsewhere"]));
    const { home, temp } = useSpecHome(env, makeTempDir("mt-run-"));
    expect(env).toEqual({ PATH: "/elsewhere", HOME: home, USERPROFILE: home, TEMP: temp, TMP: temp, TMPDIR: temp });
  });

  it("puts what a server keeps in the temp folder into the folder of the run", () => {
    expect(path.dirname(DROPS_ROOT)).toBe(path.join(inject("specHomes"), "t"));
    expect(path.dirname(os.tmpdir())).toBe(inject("specHomes"));
  });
});
