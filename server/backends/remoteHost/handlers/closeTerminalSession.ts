// End a session and close its cell on the desktop (#4360). A worktree it ran in is kept.
import { toJsonObject, type CommandHandler, type JsonObject } from "@mulmoclaude/core/remote-host";
import type { CloseRequest } from "../closeTerminalSession.js";
import type { RemoteHostHandlerDeps } from "./deps.js";
import { sessionIdOf } from "./terminalSession.js";

const closeRequestOf = (params: JsonObject): CloseRequest => {
  const sessionId = sessionIdOf(params);
  const { expiresAt } = params;
  if (typeof expiresAt !== "number" || !Number.isFinite(expiresAt)) throw new Error("expiresAt is required, in milliseconds");
  return { sessionId, expiresAt };
};

export const createCloseTerminalSession =
  ({ closeTerminalSession }: Pick<RemoteHostHandlerDeps, "closeTerminalSession">): CommandHandler =>
  async (params: JsonObject) => {
    const result = await closeTerminalSession(closeRequestOf(params));
    // The reason is what the phone shows.
    if (!result.ok) throw new Error(result.error);
    return toJsonObject({ ok: true });
  };
