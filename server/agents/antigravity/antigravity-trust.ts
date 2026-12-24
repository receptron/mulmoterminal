// Whether agy will start a turn in a directory without asking first. agy asks "Do you trust the
// contents of this project?" in any directory not listed in `trustedWorkspaces` of its settings, even
// under --dangerously-skip-permissions, and the list is matched per directory: a subdirectory of a
// trusted one is asked again (measured on agy, December 2026). A run nobody watches would wait there.
import { realpathSync } from "node:fs";
import path from "node:path";
import { isRecord } from "../../../common/isRecord.js";
import { antigravityHome } from "./antigravity-session.js";
import { readRegularFileText, readRegularFileTextSync } from "../../files/read-regular-file.js";

/** The directories agy's settings list as trusted, or [] when the settings are missing or not that
 *  shape. Only absolute paths: how agy reads an empty or relative entry is not known, and resolving one
 *  here would trust whatever directory the server happens to run in. */
export function trustedWorkspacesOf(settings: unknown): string[] {
  const list = isRecord(settings) ? settings.trustedWorkspaces : undefined;
  return Array.isArray(list) ? list.filter((entry): entry is string => typeof entry === "string" && path.isAbsolute(entry)) : [];
}

/** `cwd` is trusted when it, or the directory it resolves to, is listed as written or as resolved. */
export function isTrustedWorkspace(cwd: string, trusted: readonly string[], resolve: (dir: string) => string): boolean {
  const forms = (dir: string): string[] => [path.resolve(dir), resolve(dir)];
  const listed = new Set(trusted.flatMap(forms));
  return forms(cwd).some((form) => listed.has(form));
}

const resolveQuietly = (dir: string): string => {
  try {
    return realpathSync(dir);
  } catch {
    return path.resolve(dir);
  }
};

// Missing, not a regular file, unreadable or not JSON: nothing is trusted.
async function readSettings(file: string): Promise<unknown> {
  try {
    return JSON.parse(await readRegularFileText(file));
  } catch {
    return null;
  }
}

/** Whether an agy started in `cwd` may ask that first, before it reports anything: asked as it is started. */
export function antigravityMayAskTrust(cwd: string, home: string = antigravityHome()): boolean {
  try {
    const settings: unknown = JSON.parse(readRegularFileTextSync(path.join(home, "settings.json")));
    return !isTrustedWorkspace(cwd, trustedWorkspacesOf(settings), resolveQuietly);
  } catch {
    return true;
  }
}

/** Whether agy trusts `cwd`, read from its own settings file. */
export async function antigravityTrusts(cwd: string, home: string = antigravityHome()): Promise<boolean> {
  return isTrustedWorkspace(cwd, trustedWorkspacesOf(await readSettings(path.join(home, "settings.json"))), resolveQuietly);
}
