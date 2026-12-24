// Which session a cell's keys reach. Our pty is a tmux client, and the user can switch it to another session: from then on
// what is typed in the cell goes there. tmux tells nobody, so it is asked after input, like copy-mode (pane-mode-watch.ts):
// switching by hand takes keys as well.

export interface ShownSessionDeps {
  /** The session this client shows, or null when tmux does not say. */
  shownBy: (clientPid: number) => Promise<string | null>;
  /** The user typed into `session` from another session's cell, last at `at`. Told on what was last known as well, so it
   *  can be one key too many: only for what makes the host wait. */
  noteTyped: (session: string, at: number) => void;
  /** A Ctrl-C reached `session`. Only told when it is certain: one too many makes the host leave a draft in the box and send it. */
  noteCtrlC: (session: string, at: number) => void;
  settleMs?: number;
  maxWaitMs?: number;
}

export interface Key {
  at: number;
  isCtrlC: boolean;
}

interface Burst {
  clientPid: number;
  firstAt: number;
  lastAt: number;
  /** Where the last key was counted when it was typed. */
  lastCountedFor: string | undefined;
  /** The last Ctrl-C, and the session the client was known to show then. */
  ctrlC: { at: number; session: string | undefined } | null;
}

interface Cell {
  elsewhere: { clientPid: number; session: string } | null;
  /** Typed since tmux was last asked. */
  burst: Burst | null;
  timer: ReturnType<typeof setTimeout> | undefined;
  isAsking: boolean;
}

const DEFAULT_SETTLE_MS = 120;
// Somebody typing without a pause is still found out.
const DEFAULT_MAX_WAIT_MS = 480;

const knownOf = ({ elsewhere }: Cell, clientPid: number): string | undefined => (elsewhere?.clientPid === clientPid ? elsewhere.session : undefined);

function joined(burst: Burst | null, clientPid: number, { at, isCtrlC }: Key, session: string | undefined): Burst {
  const earlier = burst?.clientPid === clientPid ? burst : null;
  return { clientPid, firstAt: earlier?.firstAt ?? at, lastAt: at, lastCountedFor: session, ctrlC: isCtrlC ? { at, session } : (earlier?.ctrlC ?? null) };
}

export function createShownSessionWatch(deps: ShownSessionDeps) {
  const { shownBy, noteTyped, noteCtrlC, settleMs = DEFAULT_SETTLE_MS, maxWaitMs = DEFAULT_MAX_WAIT_MS } = deps;
  const cells = new Map<string, Cell>();

  function place(id: string, { lastAt, lastCountedFor, ctrlC }: Burst, shown: string | null): void {
    if (shown === null || shown === id) return;
    if (lastCountedFor !== shown) noteTyped(shown, lastAt);
    if (ctrlC?.session === shown) noteCtrlC(shown, ctrlC.at);
  }

  async function ask(id: string, cell: Cell): Promise<void> {
    const { burst } = cell;
    if (!burst) return;
    Object.assign(cell, { burst: null, timer: undefined, isAsking: true });
    const shown = await shownBy(burst.clientPid).catch(() => null);
    place(id, burst, shown);
    cell.elsewhere = shown === null || shown === id ? null : { clientPid: burst.clientPid, session: shown };
    cell.isAsking = false;
    if (cell.burst && cells.get(id) === cell) askIn(id, cell, settleMs);
  }

  function askIn(id: string, cell: Cell, delayMs: number): void {
    clearTimeout(cell.timer);
    cell.timer = setTimeout(() => void ask(id, cell), delayMs);
  }

  /** The user typed in this cell, whose client this is. */
  function typedIn(id: string, clientPid: number, key: Key): void {
    const cell = cells.get(id) ?? { elsewhere: null, burst: null, timer: undefined, isAsking: false };
    cells.set(id, cell);
    const known = knownOf(cell, clientPid);
    if (known !== undefined) noteTyped(known, key.at);
    cell.burst = joined(cell.burst, clientPid, key, known);
    if (!cell.isAsking) askIn(id, cell, Math.max(0, Math.min(settleMs, cell.burst.firstAt + maxWaitMs - key.at)));
  }

  /** The session is gone. */
  function forget(id: string): void {
    clearTimeout(cells.get(id)?.timer);
    cells.delete(id);
  }

  return { typedIn, forget };
}
