// Which session started which through spawnBackgroundChat, and the text each parent last sent its
// child (#3404). It is what limits the sendToSession TOOL to sessions the caller started — the caller
// is the broker's header, an assertion rather than a credential (routes/session-ask-routes.ts).
//
// Process lifetime on purpose: a restart forgets it, and a session started before then can no
// longer be sent to. The refusal says so (routes/sessionAsk.ts).
import { startedSessions } from "./started-sessions.js";

export interface SpawnedSessions {
  recordSpawn: (child: string, parent: string) => void;
  parentOf: (child: string) => string | undefined;
  rememberSent: (child: string, text: string) => void;
  lastSentTo: (child: string) => string | undefined;
}

/** `onSpawn` hears of each child: that it was started by a session outlives this process (started-sessions.ts). */
export function createSpawnedSessions(onSpawn: (child: string) => void = () => undefined): SpawnedSessions {
  const parents = new Map<string, string>();
  const lastSent = new Map<string, string>();
  return {
    recordSpawn: (child, parent) => {
      parents.set(child, parent);
      onSpawn(child);
    },
    parentOf: (child) => parents.get(child),
    rememberSent: (child, text) => {
      lastSent.set(child, text);
    },
    lastSentTo: (child) => lastSent.get(child),
  };
}

export const spawnedSessions = createSpawnedSessions(startedSessions.note);
