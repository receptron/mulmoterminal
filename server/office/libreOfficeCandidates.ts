import path from "node:path";
import { windowsSearchDirectories } from "../infra/process/resolve-bin.js";

// The macOS app keeps its binary inside the bundle, off PATH; Homebrew's cask links only `soffice`.
const MAC_APP_BINARY = "/Applications/LibreOffice.app/Contents/MacOS/soffice";
const POSIX_NAMES = ["soffice", "libreoffice"] as const;
// Windows runs a file by its type, so only these name an executable; the installer adds none to PATH.
const WINDOWS_NAMES = ["soffice.exe", "soffice.com"] as const;
const WINDOWS_DEFAULT_PROGRAM_FILES = "C:\\Program Files";

export interface CandidateEnv {
  PATH?: string | undefined;
  ProgramFiles?: string | undefined;
}

// `path.posix` / `path.win32` by the platform asked about, not the host's, so either is checkable anywhere.
// A relative PATH entry is skipped on both: it would be resolved against this server's directory.
function posixCandidates(pathEnv: string | undefined, platform: NodeJS.Platform): string[] {
  const dirs = (pathEnv ?? "").split(path.posix.delimiter).filter((dir) => path.posix.isAbsolute(dir));
  const onPath = dirs.flatMap((dir) => POSIX_NAMES.map((name) => path.posix.join(dir, name)));
  return platform === "darwin" ? [...onPath, MAC_APP_BINARY] : onPath;
}

function windowsCandidates(env: CandidateEnv): string[] {
  const dirs = windowsSearchDirectories(env.PATH).filter((dir) => path.win32.isAbsolute(dir));
  const onPath = dirs.flatMap((dir) => WINDOWS_NAMES.map((name) => path.win32.join(dir, name)));
  const programFiles = env.ProgramFiles !== undefined && path.win32.isAbsolute(env.ProgramFiles) ? env.ProgramFiles : WINDOWS_DEFAULT_PROGRAM_FILES;
  const installed = path.win32.join(programFiles, "LibreOffice", "program", "soffice.exe");
  return [...onPath, installed];
}

/** Where LibreOffice may be, most likely first: each PATH directory in order, then the platform's
 *  usual install place. */
export function libreOfficeCandidates(env: CandidateEnv, platform: NodeJS.Platform): string[] {
  return platform === "win32" ? windowsCandidates(env) : posixCandidates(env.PATH, platform);
}
