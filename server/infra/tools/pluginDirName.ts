// The directory name a plugin's private data / config lives under, `<workspace>/<area>/plugins/<name>/`.
//
// It is MulmoClaude's name, `encodeURIComponent(pkg)` (its `sanitisePackageNameForFs` in
// server/plugins/runtime.ts), because both apps open the SAME workspace and a plugin must find the
// state it wrote under the other one. Some plugins also hard-code that encoding to tell users where
// their config file is (edgar, email). This app used to slugify instead (`@scope/pkg` → `_scope_pkg`),
// so the older name is kept here only to carry existing directories across.

/** The directory name for `pkg`'s data / config. Throws for a name that would not stay one
 *  directory below `plugins/`: `encodeURIComponent` leaves `.` alone, so `.` and `..` survive it. */
export function pluginDirName(pkg: string): string {
  const name = encodeURIComponent(pkg);
  if (name === "" || name === "." || name === "..") throw new Error(`plugin package name cannot name a directory: ${JSON.stringify(pkg)}`);
  return name;
}

/** The name this app used before it matched MulmoClaude. */
export const legacyPluginDirName = (pkg: string): string => pkg.replace(/[^a-zA-Z0-9._-]+/g, "_");

/** What to do with a directory left under the older name. */
export type PluginDirMove = "none" | "move" | "keep-both";

export interface PluginDirState {
  legacyName: string;
  currentName: string;
  legacyExists: boolean;
  currentExists: boolean;
}

/** Move the older directory only when nothing is at the current name: when both exist the current
 *  one is what MulmoClaude reads and writes, and merging two plugins' state is not this app's call. */
export function planPluginDirMove(state: PluginDirState): PluginDirMove {
  if (state.legacyName === state.currentName || !state.legacyExists) return "none";
  return state.currentExists ? "keep-both" : "move";
}
