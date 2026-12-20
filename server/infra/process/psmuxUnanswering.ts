// psmux keeps one server per session, and after a long Windows sleep that server can stay running,
// listening and accepting connections while answering nothing (#4187). psmux's `has-session` treats
// an accepted connection with no reply as "likely exists" and exits 0, so the session reads as alive
// and every attach to it fails with `can't find session`. These rules tell such a server apart and
// find its process. Pure: the caller runs psmux and reads the file.
import type path from "node:path";

/** The platform's path functions, passed in: the server runs them as Windows, a spec may not. */
export type PathJoin = Pick<typeof path, "join">;

export interface PsmuxRead {
  status: number | null;
  stdout: string;
}

/** Whether `display-message -p -t <session> '#{session_name}'` came back naming the session. An
 *  empty answer at exit 0 is how a server that accepts but never replies looks on psmux 3.4.0. */
export const psmuxSessionAnswered = (read: PsmuxRead, sessionName: string): boolean => read.status === 0 && read.stdout.trim() === sessionName;

/** psmux's data directory: `PSMUX_DATA_DIR` when set, else `.psmux` in the home directory. */
export const psmuxDataDir = (paths: PathJoin, env: { PSMUX_DATA_DIR?: string | undefined }, home: string): string =>
  env.PSMUX_DATA_DIR?.trim() ? env.PSMUX_DATA_DIR.trim() : paths.join(home, ".psmux");

/** The `.pid` file psmux's server writes for a session under a `-L` name: `<L>__<session>.pid`. */
export const psmuxPidFile = (paths: PathJoin, dataDir: string, socketName: string, sessionName: string): string =>
  paths.join(dataDir, `${socketName}__${sessionName}.pid`);

const DIGITS_RE = /^\d+$/;

/** The server's pid from its `.pid` file, written `pid:creation_time` (or a bare pid by older
 *  releases). Null for anything else, so a malformed file never names a process to end. */
export function psmuxServerPid(contents: string): number | null {
  const parts = contents.trim().split(":");
  if (parts.length > 2 || !parts.every((part) => DIGITS_RE.test(part))) return null;
  const pid = Number(parts[0]);
  return Number.isSafeInteger(pid) && pid > 0 ? pid : null;
}
