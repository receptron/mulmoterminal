// Whether agy will start a turn in a directory without asking first. agy asks "Do you trust the
// contents of this project?" in any directory not listed in `trustedWorkspaces` of its settings, even
// under --dangerously-skip-permissions, and the list is matched per directory: a subdirectory of a
// trusted one is asked again (measured on agy, December 2026). A run nobody watches would wait there.
import { readFileSync, realpathSync } from "node:fs";
import path from "node:path";
import { isRecord } from "../../../common/isRecord.js";
import { antigravityHome } from "./antigravity-session.js";

/** The directories agy's settings list as trusted, or [] when the settings are missing or not that shape. */
export function trustedWorkspacesOf(settings: unknown): string[] {
  const list = isRecord(settings) ? settings.trustedWorkspaces : undefined;
  return Array.isArray(list) ? list.filter((entry): entry is string => typeof entry === "string") : [];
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

const readSettings = (file: string): unknown => {
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return null;
  }
};

/** Whether agy trusts `cwd`, read from its own settings file. */
export function antigravityTrusts(cwd: string, home: string = antigravityHome()): boolean {
  return isTrustedWorkspace(cwd, trustedWorkspacesOf(readSettings(path.join(home, "settings.json"))), resolveQuietly);
}
