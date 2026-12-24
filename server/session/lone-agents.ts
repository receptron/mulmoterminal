// The sessions the server starts as the only agent of a worktree, and where (#4308). A session keeps its place there whoever
// opens it again: it is asked about only while it works. Saved, since one can go on over a restart, also after its issue is done.
import { BIND_HOST, MULMOTERMINAL_HOME, PORT } from "../config/env.js";
import { reviewWorktreesRootDir, worktreesRootDir } from "../config/worktree/worktree-task.js";
import { isRecord } from "../../common/isRecord.js";
import { isUnknownArray } from "../../common/isUnknownArray.js";
import { messageOf } from "../errors.js";
import { canonicalPath } from "../infra/fs/canonical-path.js";
import { createSavedMap, perServerFile, readWhole, strictJsonFile, type SavedMap } from "../infra/fs/saved-map.js";
import { isWithin } from "../infra/fs/path-within.js";
import { trackPersistQueue } from "./reaping/persist-drain.js";

interface LoneAgent {
  session: string;
  dir: string;
}

const isLoneAgent = (value: unknown): value is LoneAgent => isRecord(value) && typeof value.session === "string" && typeof value.dir === "string";

const isSavedWhole = (saved: unknown): boolean => isUnknownArray(saved) && saved.every(isLoneAgent);

/** Without the file, nothing keeps another agent from starting beside one that still works. */
const REPAIR = "Repair it, or close every implementer and reviewer that still runs, and move it away then.";

const restored = (saved: unknown): Map<string, LoneAgent> =>
  new Map((isUnknownArray(saved) ? saved.filter(isLoneAgent) : []).map(({ session, dir }) => [session, { session, dir }]));

const lone = new Map<string, LoneAgent>();
let kept: SavedMap<LoneAgent> | null = null;
/** Why those of the server before this one are not known; null once they are. */
let unread: string | null = null;

const fileHere = (): string => perServerFile(MULMOTERMINAL_HOME, "lone-agents", BIND_HOST, PORT);

/** At once, as an agent may be started next. Tried again whenever it is asked for until it could be read. */
function readSaved(): void {
  try {
    restored(readWhole(fileHere(), isSavedWhole, REPAIR)).forEach((agent, session) => lone.set(session, agent));
    unread = null;
  } catch (err) {
    unread = messageOf(err);
    console.error(`[lone-agents] those of the server before this one are not known: ${unread}`);
  }
}

/** From here on they are saved, and those of the server before this one are known. */
export function keepLoneAgents(): void {
  const file = strictJsonFile<LoneAgent>(fileHere(), isSavedWhole, REPAIR);
  kept = createSavedMap({ file, restore: restored, unsaved: "[lone-agents] could not save a session" });
  trackPersistQueue(kept.idle);
  readSaved();
}

/** The server before this one could start some until this one had its address. */
export const readLoneAgentsAgain = readSaved;

/** Rejects when it cannot be saved: a server after this one would let another agent start beside it. None is ever forgotten, as
 *  nothing here tells for certain that a session is over. */
export async function noteLoneAgent(session: string, dir: string): Promise<void> {
  const agent = { session, dir: canonicalPath(dir) };
  await kept?.change((agents) => agents.set(session, agent));
  lone.set(session, agent);
}

/** The others the server started alone in the very directory, at work or not. */
export function loneAgentsIn(dir: string, session: string): string[] {
  if (unread !== null) readSaved();
  const here = canonicalPath(dir);
  return [...lone.values()].filter((agent) => agent.session !== session && agent.dir === here).map((agent) => agent.session);
}

/** Why it cannot be told whether one of them is in `dir`, as the last read left it. Asked of the server's own worktrees alone: they are
 *  in no other, and a file that stays unreadable must not keep the user from the rest. */
export const unreadReason = (dir: string): string | null =>
  unread !== null && [worktreesRootDir(), reviewWorktreesRootDir()].some((root) => isWithin(canonicalPath(root), canonicalPath(dir)))
    ? `MulmoTerminal cannot tell whether an agent it started works in ${dir}: ${unread}`
    : null;
