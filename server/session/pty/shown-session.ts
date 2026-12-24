// Which session a cell's keys reach. Our pty is a tmux client, and the user can switch it to another session: from then on
// what is typed in the cell goes there. tmux tells nobody, so it is asked after input, like copy-mode (pane-mode-watch.ts):
// switching by hand takes keys as well.

export interface ShownSessionDeps<K extends Key> {
  /** The session this client shows, or null when tmux does not say. */
  shownBy: (clientPid: number) => Promise<string | null>;
  /** The user typed into `session` from another session's cell, `key` last. Told on what was last known as well, so it can
   *  be one key too many: only for what makes the host wait. */
  noteTyped: (session: string, key: K) => void;
  /** tmux has said that the client shows `session`, `key` being the last one typed before it was asked. */
  noteReached: (session: string, key: K) => void;
  settleMs?: number;
  maxWaitMs?: number;
}

export interface Key {
  at: number;
}

interface Burst<K extends Key> {
  clientPid: number;
  firstAt: number;
  last: K;
  /** Where the last key was counted when it was typed. */
  lastCountedFor: string | undefined;
}

interface Cell<K extends Key> {
  elsewhere: { clientPid: number; session: string } | null;
  /** Typed since tmux was last asked. */
  burst: Burst<K> | null;
  timer: ReturnType<typeof setTimeout> | undefined;
  isAsking: boolean;
}

const DEFAULT_SETTLE_MS = 120;
// Somebody typing without a pause is still found out.
const DEFAULT_MAX_WAIT_MS = 480;

export function createShownSessionWatch<K extends Key>(deps: ShownSessionDeps<K>) {
  const { shownBy, noteTyped, noteReached, settleMs = DEFAULT_SETTLE_MS, maxWaitMs = DEFAULT_MAX_WAIT_MS } = deps;
  const cells = new Map<string, Cell<K>>();
  // For each question tmux has not answered yet, the sessions that ended meanwhile.
  const endedDuring = new Set<Set<string>>();

  /** The session the client shows, if it is another one than the cell's and still there. */
  async function lookElsewhere(id: string, clientPid: number): Promise<string | null> {
    const ended = new Set<string>();
    endedDuring.add(ended);
    const shown = await shownBy(clientPid).catch(() => null);
    endedDuring.delete(ended);
    return shown === null || shown === id || ended.has(shown) ? null : shown;
  }

  async function ask(id: string, cell: Cell<K>, { clientPid, last, lastCountedFor }: Burst<K>): Promise<void> {
    Object.assign(cell, { burst: null, isAsking: true });
    const session = await lookElsewhere(id, clientPid);
    if (session !== null && session !== lastCountedFor) noteTyped(session, last);
    if (session !== null) noteReached(session, last);
    Object.assign(cell, { elsewhere: session === null ? null : { clientPid, session }, isAsking: false });
    if (cell.burst && cells.get(id) === cell) askSoon(id, cell, cell.burst, Date.now());
  }

  function askSoon(id: string, cell: Cell<K>, burst: Burst<K>, now: number): void {
    const dueAt = Math.min(burst.last.at + settleMs, burst.firstAt + maxWaitMs);
    clearTimeout(cell.timer);
    cell.timer = setTimeout(() => void ask(id, cell, burst), Math.min(settleMs, Math.max(0, dueAt - now)));
  }

  /** The user typed in this cell, whose client this is. */
  function typedIn(id: string, clientPid: number, key: K): void {
    const cell = cells.get(id) ?? { elsewhere: null, burst: null, timer: undefined, isAsking: false };
    cells.set(id, cell);
    const known = cell.elsewhere?.clientPid === clientPid ? cell.elsewhere.session : undefined;
    if (known !== undefined) noteTyped(known, key);
    const firstAt = cell.burst?.clientPid === clientPid ? cell.burst.firstAt : key.at;
    cell.burst = { clientPid, firstAt, last: key, lastCountedFor: known };
    if (!cell.isAsking) askSoon(id, cell, cell.burst, key.at);
  }

  /** The session is gone, as a cell and as what another cell shows. */
  function forget(id: string): void {
    clearTimeout(cells.get(id)?.timer);
    cells.delete(id);
    endedDuring.forEach((ended) => ended.add(id));
    cells.forEach((cell) => {
      if (cell.elsewhere?.session === id) cell.elsewhere = null;
    });
  }

  return { typedIn, forget };
}
