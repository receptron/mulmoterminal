// The workspace directory this server was given, in the one spelling every request's directory is answered in
// (workspace.ts): as `/a/b/` it would match no cell running in `/a/b`, which the browser compares as text.
import path from "node:path";
import { canonicalDir } from "../infra/fs/path-within.js";

const DEFAULT_WORKSPACE = "mulmoclaude";

/** A relative one is kept as written: `canonicalDir` is for absolute paths only. */
export function workspaceDir(given: string | undefined, homeDir: string): string {
  const dir = given || path.join(homeDir, DEFAULT_WORKSPACE);
  return path.isAbsolute(dir) ? canonicalDir(dir) : dir;
}
