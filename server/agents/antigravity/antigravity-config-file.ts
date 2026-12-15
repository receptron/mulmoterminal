// Reading and writing the JSON files this server merges into agy's `.agents/` dir (skills.json,
// hooks.json). Both are shared with the user and with every agy session in the directory.
import { chmodSync, existsSync, statSync, writeFileSync } from "node:fs";
import { writeFileAtomicSync } from "../../files/atomic-write.js";
import { isMissingFileError, readRegularFileTextSync } from "../../files/read-regular-file.js";
import { parseJsonIfLossless } from "../../files/json-lossless.js";
import { excludeFromGit } from "../git-exclude.js";

function readConfig(file: string, parse: (text: string) => unknown): unknown {
  let text: string;
  try {
    text = readRegularFileTextSync(file);
  } catch (err) {
    return isMissingFileError(err) ? {} : null;
  }
  return parse(text);
}

const parseJson = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
};

/** The parsed file, to be merged and written back: `{}` when absent, null when it must not be
 *  rewritten — not JSON (someone else's file), holding a number a rewrite would change, or not a
 *  regular file (a synchronous read of a FIFO would wait until a writer came). */
export function readAntigravityConfig(file: string): unknown {
  return readConfig(file, (text) => parseJsonIfLossless(text)?.value ?? null);
}

/** The parsed file, only to be looked at: a number JSON.parse rounds changes nothing a reader asks. */
export function inspectAntigravityConfig(file: string): unknown {
  return readConfig(file, parseJson);
}

/** The rename replaces the file, so an existing one's mode (a user's 0600, say) is given to the
 *  temp — otherwise the umask decides it. Created with it, so a narrower mode holds even if the
 *  chmod (which only restores bits the umask stripped) fails. */
function keepingModeOf(file: string): (tmp: string, data: string) => void {
  const mode = existsSync(file) ? statSync(file).mode & 0o7777 : undefined;
  return (tmp, data) => {
    writeFileSync(tmp, data, { mode });
    if (mode === undefined) return;
    try {
      chmodSync(tmp, mode);
    } catch {
      // Best effort: the creation mode above already kept it from widening.
    }
  };
}

/** Write the merged file and keep it out of the user's `git status` (git-exclude.ts). Atomic,
 *  because agy re-reads these files on every turn and a running session must never see a
 *  truncated one — one malformed hooks.json entry drops the user's hooks along with ours. Quiet on
 *  failure: a read-only project is a reason for agy to go without, not for the cell to fail. */
export function writeAntigravityConfig(cwd: string, file: string, config: Record<string, unknown>, excludeEntry: string): void {
  try {
    writeFileAtomicSync(file, JSON.stringify(config, null, 2) + "\n", keepingModeOf(file));
    excludeFromGit(cwd, excludeEntry);
  } catch (err) {
    console.warn(`[antigravity] could not write ${file}: ${err}`);
  }
}
