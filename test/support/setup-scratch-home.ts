// Every spec file runs under a home of its own. The server settles where its state lives when a module is loaded, from the
// home folder, so a spec that did not move it wrote into the developer's own `~/.mulmoterminal`, and could fail on what an
// earlier run had left there.
//
// The home is never put back: a write still on its way when the file ends would go to the real one.
import os from "node:os";
import { inject } from "vitest";
import { dropFolderOverrides, makeSpecHome } from "./spec-home.js";

dropFolderOverrides(process.env);

const home = makeSpecHome(inject("specHomes"));
// `os.homedir()` reads USERPROFILE on Windows and HOME everywhere else.
process.env.HOME = home;
process.env.USERPROFILE = home;
if (os.homedir() !== home) throw new Error(`os.homedir() still answers ${os.homedir()} after HOME and USERPROFILE were pointed at ${home}`);
