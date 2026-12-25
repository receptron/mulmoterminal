// End a session and close its cell on the desktop (#4360). A worktree it ran in is kept.
import { toJsonObject, type CommandHandler, type JsonObject } from "@mulmoclaude/core/remote-host";
import type { RemoteHostHandlerDeps } from "./deps.js";
import { sessionIdOf } from "./terminalSession.js";

export const createCloseTerminalSession =
  ({ closeTerminalSession }: Pick<RemoteHostHandlerDeps, "closeTerminalSession">): CommandHandler =>
  async (params: JsonObject) => {
    const result = await closeTerminalSession(sessionIdOf(params));
    // The reason is what the phone shows.
    if (!result.ok) throw new Error(result.error);
    return toJsonObject({ ok: true });
  };
