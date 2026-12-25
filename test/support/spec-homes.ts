// The folder that every spec file's own home folder is made in (setup-scratch-home.ts), removed when the whole run is over.
// Not when its file is: a write still on its way then makes the folder again, and nobody would remove that one.
import { mkdtempSync, readdirSync, realpathSync, rmSync } from "node:fs";
import { tmpdir, userInfo } from "node:os";
import path from "node:path";
import type { TestProject } from "vitest/node";
import { homeScopeSuffix } from "../../server/config/home-scope.js";

declare module "vitest" {
  export interface ProvidedContext {
    specHomes: string;
  }
}

const remove = (dir: string): void => rmSync(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });

// A server keeps the files dropped into it in the temp directory too, named after its home (session-drops.ts). None for a home
// that has no name of its own there: that folder is the live server's.
const dropsOf = (home: string): string[] => {
  const suffix = homeScopeSuffix(home, userInfo().homedir);
  return suffix === "" ? [] : [path.join(tmpdir(), `mulmoterminal-drops${suffix}`)];
};

export default function makeSpecHomes(project: TestProject): () => void {
  const homes = realpathSync.native(mkdtempSync(path.join(tmpdir(), "mt-spec-homes-")));
  project.provide("specHomes", homes);
  return () => {
    readdirSync(homes)
      .flatMap((name) => dropsOf(path.join(homes, name)))
      .forEach(remove);
    remove(homes);
  };
}
