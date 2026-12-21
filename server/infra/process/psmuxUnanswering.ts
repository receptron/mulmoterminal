// psmux keeps one server per session, and after a long Windows sleep that server can stay running,
// listening and accepting connections while answering nothing (#4187). psmux's `has-session` treats
// an accepted connection with no reply as "likely exists" and exits 0, so the session reads as alive
// and every attach to it fails with `can't find session`. These rules tell such a server apart and
// identify its process. Pure: the caller runs psmux and reads the file.
import type path from "node:path";

/** The platform's path functions, passed in: the server runs them as Windows, a spec may not. */
export type PathJoin = Pick<typeof path, "join">;

export interface PsmuxRead {
  status: number | null;
  stdout: string;
  stderr: string;
  /** Our own client timed out: nothing is known about the server. */
  timedOut?: true;
}

/** What one `display-message -p -t <session> '#{session_name}'` says about the server.
 *  `unknown` covers everything that is not one of the two clear answers, and never ends anything. */
export type PsmuxReadVerdict = "answered" | "silent" | "unknown";

// The lost-reply error psmux builds when a command that always prints gets an empty reply
// (exchange_requiring_reply in psmux's session.rs). An io timeout's wording is the OS's and
// locale's, so it is not trusted to mean silence.
const LOST_REPLY = "no reply from server";

// Silence is a completed client that heard nothing: on psmux 3.4.0 nothing at all at exit 0, on later
// versions psmux's own lost-reply error.
export function psmuxReadVerdict(read: PsmuxRead, sessionName: string): PsmuxReadVerdict {
  if (read.timedOut) return "unknown";
  const stdout = read.stdout.trim();
  if (read.status === 0 && stdout === sessionName) return "answered";
  if (stdout !== "") return "unknown";
  if (read.status === 0) return read.stderr.trim() === "" ? "silent" : "unknown";
  return read.status !== null && read.stderr.includes(LOST_REPLY) ? "silent" : "unknown";
}

/** psmux's data directory: `PSMUX_DATA_DIR` when set, else `.psmux` in the home directory. */
export const psmuxDataDir = (paths: PathJoin, env: { PSMUX_DATA_DIR?: string | undefined }, home: string): string =>
  env.PSMUX_DATA_DIR?.trim() ? env.PSMUX_DATA_DIR.trim() : paths.join(home, ".psmux");

const SAFE_NAME_RE = /^[A-Za-z0-9_-]+$/;

/** The `.pid` file psmux keeps for a session of the `-L` server `socketName`, or null when either
 *  name could step out of the data directory. */
export function psmuxPidFile(paths: PathJoin, dataDir: string, socketName: string, sessionName: string): string | null {
  if (!SAFE_NAME_RE.test(socketName) || !SAFE_NAME_RE.test(sessionName)) return null;
  return paths.join(dataDir, `${socketName}__${sessionName}.pid`);
}

export interface PsmuxPidRecord {
  pid: number;
  /** The process's creation FILETIME as psmux recorded it, in decimal. */
  creationTime: string;
}

const DIGITS_RE = /^\d+$/;
const MAX_WINDOWS_PID = 0xffffffff;

/** A `.pid` file body, `pid:creation_filetime`. Only that form identifies a process: psmux itself
 *  refuses to force-kill on a bare pid, and so does this. */
export function psmuxPidRecord(contents: string): PsmuxPidRecord | null {
  const [pidText = "", creationTime = "", ...rest] = contents.trim().split(":");
  if (rest.length > 0 || !DIGITS_RE.test(pidText) || !DIGITS_RE.test(creationTime)) return null;
  const pid = Number(pidText);
  if (!Number.isSafeInteger(pid) || pid <= 0 || pid > MAX_WINDOWS_PID) return null;
  if (BigInt(creationTime) === 0n) return null;
  return { pid, creationTime };
}

/** Whether the creation time Windows reports for the pid now is the one psmux recorded, so the pid
 *  still names that server and not a process that reused the number. */
export function sameCreationTime(recorded: string, reported: string | null): boolean {
  const now = reported?.trim() ?? "";
  return DIGITS_RE.test(recorded) && DIGITS_RE.test(now) && BigInt(recorded) === BigInt(now);
}
