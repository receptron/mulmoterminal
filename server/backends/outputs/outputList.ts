// What the header's Outputs menu offers for a directory (#4052): the newest files at the top level of
// each folder its `.mulmoterminal.json` names under `outputs`. Which entries count and their order
// are decided in common/outputFiles.ts; this reads the disk.
import { opendir, stat } from "node:fs/promises";
import path from "node:path";

import { isOutputName, newestOutputs, type OutputFile } from "../../../common/outputFiles.js";
import { paneNamesExactly } from "./paneNameable.js";

/** How many entries one folder may have READ. A render folder can hold thousands of frames, and a
 *  listing cannot be asked for its newest without reading every name. Past this the menu offers what
 *  it read, so a folder that large shows some of its files rather than stalling the header. */
export const MAX_ENTRIES_PER_DIR = 2000;

/** Stats in flight at once: enough for one round on a usual folder, bounded on a large one. */
const STAT_BATCH = 64;

export interface OutputDisk {
  /** Up to `max` names directly in `dir`, in whatever order the disk gives them. */
  names(dir: string, max: number): Promise<string[]>;
  /** The file's modification time, or null when it is not a regular file or cannot be read. */
  fileTime(absPath: string): Promise<number | null>;
}

async function namesIn(dir: string, max: number): Promise<string[]> {
  const names: string[] = [];
  const handle = await opendir(dir);
  try {
    for await (const entry of handle) {
      names.push(entry.name);
      if (names.length >= max) break;
    }
  } finally {
    await handle.close().catch(() => undefined);
  }
  return names;
}

async function fileTime(absPath: string): Promise<number | null> {
  try {
    const info = await stat(absPath);
    return info.isFile() ? info.mtimeMs : null;
  } catch {
    return null;
  }
}

export const realOutputDisk: OutputDisk = { names: namesIn, fileTime };

async function filesIn(dir: string, disk: OutputDisk, windowsPaths: boolean): Promise<OutputFile[]> {
  const names = await disk.names(dir, MAX_ENTRIES_PER_DIR).catch((): string[] => []);
  const join = windowsPaths ? path.win32.join : path.posix.join;
  const paths = names
    .filter(isOutputName)
    .map((name) => join(dir, name))
    .filter((absPath) => paneNamesExactly(absPath, windowsPaths));
  const batches = Array.from({ length: Math.ceil(paths.length / STAT_BATCH) }, (_, i) => paths.slice(i * STAT_BATCH, (i + 1) * STAT_BATCH));
  const found: OutputFile[] = [];
  for (const batch of batches) {
    const times = await Promise.all(batch.map((absPath) => disk.fileTime(absPath)));
    batch.forEach((absPath, i) => {
      const mtimeMs = times[i];
      if (mtimeMs !== null && mtimeMs !== undefined) found.push({ path: absPath, mtimeMs });
    });
  }
  return found;
}

/** The newest files across `dirs`, newest first. A folder that cannot be read contributes nothing, and
 *  a file the pane would open under another name is left out. */
export async function listOutputs(
  dirs: readonly string[],
  disk: OutputDisk = realOutputDisk,
  windowsPaths: boolean = process.platform === "win32",
): Promise<OutputFile[]> {
  const perDir = await Promise.all(dirs.map((dir) => filesIn(dir, disk, windowsPaths)));
  return newestOutputs(perDir.flat());
}
