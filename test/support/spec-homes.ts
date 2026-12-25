// The folder that every spec file's own home folder is made in (setup-scratch-home.ts), removed when the whole run is over.
// Not when its file is: a write still on its way then makes the folder again, and nobody would remove that one.
import { mkdtempSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { TestProject } from "vitest/node";
import { dropsOf, removeSpecHomes } from "./spec-home.js";

declare module "vitest" {
  export interface ProvidedContext {
    specHomes: string;
  }
}

export default function makeSpecHomes(project: TestProject): () => void {
  // Asked before any spec starts, so that none runs where homes are not told apart.
  dropsOf(tmpdir());
  const homes = realpathSync.native(mkdtempSync(path.join(tmpdir(), "mt-spec-homes-")));
  project.provide("specHomes", homes);
  return () => removeSpecHomes(homes);
}
