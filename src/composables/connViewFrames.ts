import { isRemoteHost } from "../components/remoteCell";
import type { ConnStatus, ConnTarget } from "./useTerminalConnections";
import { sessionExitOf } from "./serverMessage";
import { paneModeOf } from "../../common/paneModeFrame";
import { agentsFrameOf } from "../../common/activeAgents";
import { quietFrameOf } from "../../common/quietFrame";
import { heatFrameOf, type HeatLevel } from "../../common/playfulEffects";

/** What a terminal view shows of its connection. */
export interface ConnViewState {
  status: ConnStatus;
  serverCwd: string | null;
  inCopyMode: boolean;
  /** Copy-mode has reached the top of the pane's history (#3649). Never true outside copy-mode. */
  copyModeAtTop: boolean;
  /** Scrolled up INSIDE a full-screen app that took the wheel, where tmux knows nothing (#3650). */
  scrolledUpInApp: boolean;
  heatLevel: HeatLevel;
  /** How many finales this socket was told of, so a view can react to each one. */
  heatFinales: number;
  /** How many of the session's agents sent a prompt or tool hook lately (#4387). */
  activeAgents: number;
  /** The session is running and the server has had no report of it for a while (#4387). */
  isSilent: boolean;
  /** The session itself ended (not just the client). Kept on the slot so a remounted cell still knows. */
  sessionEnded: boolean;
  /** A command slot's command ended (or failed to start). Kept on the slot so a remounted cell offers "Run again". */
  commandExited: boolean;
  /** Another page took the session over, where it goes on: this slot must not take it back by itself. */
  isElsewhere?: boolean;
}

/** A slot that has not heard from its socket yet. */
export const initialConnView = (serverCwd: string | null): ConnViewState => ({
  status: "connecting",
  serverCwd,
  inCopyMode: false,
  copyModeAtTop: false,
  scrolledUpInApp: false,
  heatLevel: 0,
  heatFinales: 0,
  activeAgents: 0,
  isSilent: false,
  sessionEnded: false,
  commandExited: false,
});

/** For every frame that ends the connection. A session the server ended, or one that failed to start (`error`), marks the slot; a lost client does not.
 *  On a command's slot any exit or failed start (`isCommand`) also marks the command ended. */
export function applySessionExit(view: ConnViewState | undefined, msg: Record<string, unknown>, isCommand = false): void {
  if (view && msg.type === "superseded") view.isElsewhere = true;
  else delete view?.isElsewhere;
  if (view && (msg.type === "error" || sessionExitOf(msg).sessionEnded)) view.sessionEnded = true;
  if (view && isCommand) view.commandExited = true;
}

/** The slot saw an agent of this session of this server's end. One that another page took over goes on there. */
export function endedHere(
  slot: { sawExit: boolean; knownSessionId: string | null; target: Pick<ConnTarget, "command" | "remoteHost" | "sessionId"> },
  view: ConnViewState | undefined,
  session: string,
): boolean {
  const { sawExit, knownSessionId, target } = slot;
  return sawExit && !view?.isElsewhere && !target.command && !isRemoteHost(target.remoteHost) && (knownSessionId ?? target.sessionId) === session;
}

/** Output is what clears it: the server sends `session` before it spawns, so that frame proves nothing runs. */
export function applySessionOutput(view: ConnViewState | undefined): void {
  if (view?.sessionEnded) view.sessionEnded = false;
}

/** What the wheel guard says, not a frame: whether the user is scrolled up inside the app (#3650). */
export function applyScrolledUpInApp(view: ConnViewState | undefined, up: boolean): void {
  if (view) view.scrolledUpInApp = up;
}

/** Apply a frame that only changes what the view shows: the copy-mode banner (#2207), its top
 *  (#3649), the heat, the active agents and the silence. Answers whether the pane just LEFT copy-mode: the wheel's scroll debt was
 *  counted against tmux's history, which is back at its bottom, so the caller writes it off. */
export function applyViewFrame(view: ConnViewState | undefined, msg: Record<string, unknown>): boolean {
  if (!view) return false;
  const paneMode = paneModeOf(msg);
  const leftCopyMode = paneMode !== null && view.inCopyMode && !paneMode.inCopyMode;
  if (paneMode) Object.assign(view, { inCopyMode: paneMode.inCopyMode, copyModeAtTop: paneMode.atTop });
  const heat = heatFrameOf(msg);
  if (heat) Object.assign(view, { heatLevel: heat.level, heatFinales: view.heatFinales + (heat.finale ? 1 : 0) });
  const agents = agentsFrameOf(msg);
  if (agents) view.activeAgents = agents.count;
  const silence = quietFrameOf(msg);
  if (silence) view.isSilent = silence.quiet;
  return leftCopyMode;
}
