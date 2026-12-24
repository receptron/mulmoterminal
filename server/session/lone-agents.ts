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

const KEPT_LONE_AGENTS = 2000;

const isLoneAgent = (value: unknown): value is LoneAgent => isRecord(value) && typeof value.session === "string" && typeof value.dir === "string";

const restored = (saved: unknown): Map<string, LoneAgent> =>
  new Map((isUnknownArray(saved) ? saved.filter(isLoneAgent) : []).map(({ session, dir }) => [session, { session, dir }]));

const lone = new Map<string, LoneAgent>();
let kept: SavedMap<LoneAgent> | null = null;

/** From here on they are saved, and those of the server before this one are known: at once, as a cell may connect next. */
export function keepLoneAgents(): void {
  const file = perServerFile(MULMOTERMINAL_HOME, "lone-agents", BIND_HOST, PORT);
  try {
    restored(readWhole(file, isUnknownArray)).forEach((agent, session) => lone.set(session, agent));
  } catch (err) {
    console.error(`[lone-agents] those of the server before this one are not known: ${messageOf(err)}`);
  }
  kept = createSavedMap({
    file: savedJsonFile(file, "[lone-agents] the saved sessions"),
    restore: restored,
    unsaved: "[lone-agents] could not save a session",
  });
  trackPersistQueue(kept.idle);
}

/** Resolves once it is on disk, or could not be. */
export async function noteLoneAgent(session: string, dir: string): Promise<void> {
  const agent = { session, dir: canonicalPath(dir) };
  lone.set(session, agent);
  const noted = kept?.record((agents) => {
    agents.set(session, agent);
    [...agents.keys()].slice(0, -KEPT_LONE_AGENTS).forEach((oldest) => agents.delete(oldest));
  });
  await noted?.catch((err: unknown) => console.error(`[lone-agents] could not save session ${session}: ${messageOf(err)}`));
}

/** The others the server started alone in the very directory, at work or not. */
export function loneAgentsIn(dir: string, session: string): string[] {
  const here = canonicalPath(dir);
  return [...lone.values()].filter((agent) => agent.session !== session && agent.dir === here).map((agent) => agent.session);
}
