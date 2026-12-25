// Every spec file runs under a home of its own. The server settles where its state lives when a module is loaded, from the
// home folder, so a spec that did not move it wrote into the developer's own `~/.mulmoterminal`, and could fail on what an
// earlier run had left there.
//
// The home is never put back: a write still on its way when the file ends would go to the real one.
import os from "node:os";
import { inject } from "vitest";
import { useSpecHome } from "./spec-home.js";

const { home, temp } = useSpecHome(process.env, inject("specHomes"));
if (os.homedir() !== home || os.tmpdir() !== temp) throw new Error(`the home and temp folders are ${os.homedir()} and ${os.tmpdir()}, not ${home} and ${temp}`);
