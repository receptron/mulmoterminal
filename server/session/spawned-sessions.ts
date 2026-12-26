// Which session started which through spawnBackgroundChat, and the text each parent last sent its
// child (#3404). It is what limits the sendToSession TOOL to sessions the caller started — the caller
// is the broker's header, an assertion rather than a credential (routes/session-ask-routes.ts).
//
// Process lifetime on purpose: a restart forgets it, and a session started before then can no
// longer be sent to. The refusal says so (routes/sessionAsk.ts). What goes on over a restart is recorded
// again by whoever takes it up: the reviews and the issue queue.
export interface SpawnedSessions {
  recordSpawn: (child: string, parent: string) => void;
  parentOf: (child: string) => string | undefined;
  rememberSent: (child: string, text: string) => void;
  lastSentTo: (child: string) => string | undefined;
  /** Another agent is in its session now, or none. */
  forget: (child: string) => void;
}

export function createSpawnedSessions(): SpawnedSessions {
  const parents = new Map<string, string>();
  const lastSent = new Map<string, string>();
  return {
    recordSpawn: (child, parent) => {
      parents.set(child, parent);
    },
    parentOf: (child) => parents.get(child),
    rememberSent: (child, text) => {
      lastSent.set(child, text);
    },
    lastSentTo: (child) => lastSent.get(child),
    forget: (child) => {
      parents.delete(child);
      lastSent.delete(child);
    },
  };
}

export const spawnedSessions = createSpawnedSessions();
