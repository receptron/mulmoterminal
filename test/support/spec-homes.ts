// The folder of a run: every spec file's own home folder is in it (setup-scratch-home.ts), and the temp folder they share. It is
// all that is removed when the run is over. Not each home with its file: a write still on its way then makes the folder again,
// and nobody would remove that one.
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir, userInfo } from "node:os";
import path from "node:path";
import type { TestProject } from "vitest/node";

declare module "vitest" {
  export interface ProvidedContext {
    specHomes: string;
  }
}

export default function makeSpecHomes(project: TestProject): () => void {
  // Throws for an account without a home. No spec may start there: every home would get the live tmux server's name (home-scope.ts).
  userInfo();
  // Short, because the path of a socket made below it has a limit.
  const homes = realpathSync.native(mkdtempSync(path.join(tmpdir(), "mt-")));
  project.provide("specHomes", homes);
  return () => rmSync(homes, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
}
