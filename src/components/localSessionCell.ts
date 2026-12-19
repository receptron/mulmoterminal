// A session id this machine reports — a chat it spawned, an agent's pane command, a GitHub board
// record, a collection chat — names one of THIS machine's cells. A remote cell carrying the same id
// is another conversation on another host (#4157), so it is never the answer.
import { isRemoteHost } from "./remoteCell";

interface SessionCell {
  session: string | null;
  remoteHost?: string | undefined;
}

interface LaunchedCell extends SessionCell {
  cwd: string | null;
}

export const isLocalCellOf = (cell: SessionCell, session: string): boolean => cell.session === session && !isRemoteHost(cell.remoteHost);

export const localCellOf = <T extends SessionCell>(cells: readonly T[], session: string): T | undefined => cells.find((cell) => isLocalCellOf(cell, session));

/** The sessions this machine's cells hold, in order. */
export const localSessionIds = (cells: readonly SessionCell[]): string[] =>
  cells.flatMap((cell) => (cell.session !== null && !isRemoteHost(cell.remoteHost) ? [cell.session] : []));

/** The directories this machine's launched cells run in, in order. A remote cell's cwd is a path on its host. */
export const localOpenCwds = (cells: readonly LaunchedCell[]): string[] =>
  cells.flatMap((cell) => (cell.session !== null && cell.session !== "" && cell.cwd !== null && !isRemoteHost(cell.remoteHost) ? [cell.cwd] : []));
