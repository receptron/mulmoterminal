import { setTimeout as sleep } from "node:timers/promises";
import type { WebSocket } from "ws";
import { tmuxHasSessionAsync } from "../infra/process/tmux.js";
import { isComingBack } from "../session/coming-back.js";
import { ptys } from "../session/registry.js";
import { sendFrame } from "../session/ws-frames.js";
import { acceptTerminalConnection, clientStillConnected, type WsUpgradeRequest } from "./ws-accept.js";

const LOOK_AGAIN_MS = 500;

export const COMING_BACK_TEXT =
  "MulmoTerminal goes on with the work of this session by itself, and this cell opens then. " +
  "It may have to wait for a free place or for GitHub: the Overview shows where it stands.\r\n";

const isAwaited = async (id: string): Promise<boolean> => (await isComingBack(id)) && !ptys.has(id) && !(await tmuxHasSessionAsync(id));

/** Connects a page that shows a session again once the server has started it, or will not any more. */
export async function onceBack(ws: WebSocket, req: WsUpgradeRequest, connect: () => Promise<void>): Promise<void> {
  const { requested, early } = acceptTerminalConnection(ws, req);
  if (requested === null || !(await isAwaited(requested))) return connect();
  sendFrame(ws, { type: "output", data: COMING_BACK_TEXT });
  while (ws.readyState === ws.OPEN && (await isAwaited(requested))) await sleep(LOOK_AGAIN_MS, undefined, { ref: false });
  if (!clientStillConnected(ws, "coming-back", requested, early)) return;
  return connect();
}
