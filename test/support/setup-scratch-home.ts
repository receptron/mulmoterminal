// Every spec file runs under a home of its own. The server settles where its state lives when a module is loaded, from the
// home folder, so a spec that did not move it wrote into the developer's own `~/.mulmoterminal`, and could fail on what an
// earlier run had left there.
//
// The home is never put back: a write still on its way when the file ends would go to the real one.
import { mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { inject } from "vitest";
import { TERMINAL_AGENTS } from "../../common/sessionAgent.js";
import { agentHomeEnvVar } from "../../server/agents/agent-homes.js";

// These name a folder outside the home, and a spec started from a cell inherits them.
["MULMOTERMINAL_HOME", ...TERMINAL_AGENTS.map(agentHomeEnvVar)].forEach((name) => name !== null && Reflect.deleteProperty(process.env, name));

const home = mkdtempSync(path.join(inject("specHomes"), "home-"));
// `os.homedir()` reads USERPROFILE on Windows and HOME everywhere else.
process.env.HOME = home;
process.env.USERPROFILE = home;
if (os.homedir() !== home) throw new Error(`os.homedir() still answers ${os.homedir()} after HOME and USERPROFILE were pointed at ${home}`);
