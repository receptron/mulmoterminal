// Tells the open cells when codex's name for a running session changes (#4367).
//
// Polling, not fs.watch, for codex-activity-watch.ts's reason. An unchanged index costs one stat.
import type { SessionNameEvent } from "../../../common/sessionNameChannel.js";
import { codexSessionName } from "../../agents/codex/codex-session-name.js";
import { messageOf } from "../../errors.js";
import { ptys } from "../registry.js";
import { codexSessionsUnder, sessionHome } from "../session-home.js";

export const CODEX_NAME_POLL_MS = 3000;

export interface CodexNameWatchDeps {
  runningIds: () => string[];
  /** undefined when it could not be read, which is not news. */
  nameOf: (sessionId: string) => Promise<string | null | undefined>;
  publish: (event: SessionNameEvent) => void;
}

/** One pass over the running sessions, telling only what differs from the pass before. */
export function createCodexNameCheck(deps: CodexNameWatchDeps): () => Promise<void> {
  const told = new Map<string, string | null>();

  async function checkOne(sessionId: string): Promise<void> {
    const name = await deps.nameOf(sessionId);
    if (name === undefined || name === (told.get(sessionId) ?? null)) return;
    told.set(sessionId, name);
    deps.publish({ sessionId, name });
  }

  return async () => {
    const running = new Set(deps.runningIds());
    [...told.keys()].filter((id) => !running.has(id)).forEach((id) => told.delete(id));
    await Promise.all([...running].map(checkOne));
  };
}

const runningCodexIds = (): string[] => [...ptys].filter(([, entry]) => entry.agent === "codex").map(([id]) => id);

// A running session is bound to its login, so its home is known without looking for its rollout.
const runningCodexName = (id: string) => codexSessionName(id, codexSessionsUnder(sessionHome("codex", id)));

export function startCodexNameWatch(publish: CodexNameWatchDeps["publish"]): void {
  const check = createCodexNameCheck({ runningIds: runningCodexIds, nameOf: runningCodexName, publish });
  const scheduleNext = (): void => {
    setTimeout(() => {
      check()
        .catch((err) => console.warn(`[codex-name] the names could not be checked: ${messageOf(err)}`))
        .finally(scheduleNext);
    }, CODEX_NAME_POLL_MS).unref();
  };
  scheduleNext();
}
