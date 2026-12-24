// The sessions the user opened: what one of them asks for is the user's own word (#4308). Only these are listed, so a
// session nobody noted, or one that was forgotten, does not speak for the user. Saved, since they go on over a restart.
import { BIND_HOST, MULMOTERMINAL_HOME, PORT } from "../config/env.js";
import { isRecord } from "../../common/isRecord.js";
import { isUnknownArray } from "../../common/isUnknownArray.js";
import { messageOf } from "../errors.js";
import { createSavedMap, perServerFile, savedJsonFile, type SavedFile } from "../infra/fs/saved-map.js";
import { trackPersistQueue } from "./reaping/persist-drain.js";

export interface UserSession {
  session: string;
}

export interface UserSessions {
  /** The user opened it: as a new terminal here, with a button, or from the phone. */
  note: (session: string) => void;
  has: (session: string) => Promise<boolean>;
  idle: () => Promise<void>;
}

export const KEPT_USER_SESSIONS = 5000;

const isUserSession = (value: unknown): value is UserSession => isRecord(value) && typeof value.session === "string";

const restored = (saved: unknown): Map<string, UserSession> =>
  new Map((isUnknownArray(saved) ? saved.filter(isUserSession) : []).map(({ session }) => [session, { session }]));

export function createUserSessions(file: SavedFile<UserSession>): UserSessions {
  const saved = createSavedMap({ file, restore: restored, unsaved: "[user-sessions] could not save a session" });
  // Those of this server too when the file cannot be read.
  const own = new Set<string>();
  return {
    note(session) {
      own.add(session);
      const noted = saved.record((sessions) => {
        if (!sessions.has(session)) sessions.set(session, { session });
        [...sessions.keys()].slice(0, -KEPT_USER_SESSIONS).forEach((oldest) => sessions.delete(oldest));
      });
      noted.catch((err: unknown) => console.error(`[user-sessions] could not save session ${session}: ${messageOf(err)}`));
    },
    has: async (session) => own.has(session) || (await saved.current()).has(session),
    idle: saved.idle,
  };
}

let kept: UserSessions | null = null;

/** Those of this server, from here on: until then nothing is noted, and nobody speaks for the user. */
export function keepUserSessions(): UserSessions {
  const file = perServerFile(MULMOTERMINAL_HOME, "user-sessions", BIND_HOST, PORT);
  kept = createUserSessions(savedJsonFile(file, "[user-sessions] the saved sessions"));
  trackPersistQueue(kept.idle);
  return kept;
}

/** True as well while none are kept: nobody can say then that the user did not. */
export const openedByUser = async (session: string): Promise<boolean> => kept === null || (await kept.has(session));

export const noteUserSession = (session: string): void => kept?.note(session);
