// The sessions that another session, or the issue queue, started: what they ask for is not the user's own word (#4308).
// Saved, since they go on over a restart of the server.
import { BIND_HOST, MULMOTERMINAL_HOME, PORT } from "../config/env.js";
import { isRecord } from "../../common/isRecord.js";
import { isUnknownArray } from "../../common/isUnknownArray.js";
import { messageOf } from "../errors.js";
import { createSavedMap, perServerFile, savedJsonFile, type SavedFile } from "../infra/fs/saved-map.js";
import { trackPersistQueue } from "./reaping/persist-drain.js";

export interface StartedSession {
  session: string;
}

export interface StartedSessions {
  note: (session: string) => void;
  has: (session: string) => Promise<boolean>;
  idle: () => Promise<void>;
}

export const KEPT_STARTED = 5000;

const isStarted = (value: unknown): value is StartedSession => isRecord(value) && typeof value.session === "string";

const restored = (saved: unknown): Map<string, StartedSession> =>
  new Map((isUnknownArray(saved) ? saved.filter(isStarted) : []).map(({ session }) => [session, { session }]));

export function createStartedSessions(file: SavedFile<StartedSession>): StartedSessions {
  const saved = createSavedMap({ file, restore: restored, unsaved: "[started-sessions] could not save a session" });
  // Those of this server too when the file cannot be read.
  const own = new Set<string>();
  return {
    note(session) {
      own.add(session);
      const noted = saved.record((sessions) => {
        if (!sessions.has(session)) sessions.set(session, { session });
        [...sessions.keys()].slice(0, -KEPT_STARTED).forEach((oldest) => sessions.delete(oldest));
      });
      noted.catch((err: unknown) => console.error(`[started-sessions] could not save session ${session}: ${messageOf(err)}`));
    },
    has: async (session) => own.has(session) || (await saved.current()).has(session),
    idle: saved.idle,
  };
}

export const startedSessions = createStartedSessions(
  savedJsonFile(perServerFile(MULMOTERMINAL_HOME, "started-sessions", BIND_HOST, PORT), "[started-sessions] the saved sessions"),
);
trackPersistQueue(startedSessions.idle);
