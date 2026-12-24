// The sessions the server starts as the only agent of a worktree, and where (#4308). A session keeps its place there whoever
// opens it again: it is asked about only while it works. Saved, since one can go on over a restart, also after its issue is done.
import { BIND_HOST, MULMOTERMINAL_HOME, PORT } from "../config/env.js";
import { isRecord } from "../../common/isRecord.js";
import { isUnknownArray } from "../../common/isUnknownArray.js";
import { messageOf } from "../errors.js";
import { canonicalPath } from "../infra/fs/canonical-path.js";
import { createSavedMap, perServerFile, readWhole, savedJsonFile, type SavedMap } from "../infra/fs/saved-map.js";
import { trackPersistQueue } from "./reaping/persist-drain.js";

interface LoneAgent {
  session: string;
  dir: string;
}

const isLoneAgent = (value: unknown): value is LoneAgent => isRecord(value) && typeof value.session === "string" && typeof value.dir === "string";

const restored = (saved: unknown): Map<string, LoneAgent> =>
  new Map((isUnknownArray(saved) ? saved.filter(isLoneAgent) : []).map(({ session, dir }) => [session, { session, dir }]));

const lone = new Map<string, LoneAgent>();
let kept: SavedMap<LoneAgent> | null = null;
let isRead = false;

const fileHere = (): string => perServerFile(MULMOTERMINAL_HOME, "lone-agents", BIND_HOST, PORT);

/** At once, as an agent may be started next. Tried again whenever it is asked for until it could be read. */
function readSaved(): void {
  isRead = false;
  try {
    restored(readWhole(fileHere(), isUnknownArray)).forEach((agent, session) => lone.set(session, agent));
    isRead = true;
  } catch (err) {
    console.error(`[lone-agents] those of the server before this one are not known: ${messageOf(err)}`);
  }
}

/** From here on they are saved, and those of the server before this one are known. */
export function keepLoneAgents(): void {
  const file = savedJsonFile<LoneAgent>(fileHere(), "[lone-agents] the saved sessions");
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
  if (kept !== null && !isRead) readSaved();
  const here = canonicalPath(dir);
  return [...lone.values()].filter((agent) => agent.session !== session && agent.dir === here).map((agent) => agent.session);
}
