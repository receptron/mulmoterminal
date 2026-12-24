// Which session a cell's keys reach. Our pty is a tmux client, and the user can switch it to another session: from then on
// what is typed in the cell goes there. tmux tells nobody, so it is asked after input, like copy-mode (pane-mode-watch.ts):
// switching by hand takes keys as well.

export interface ShownSessionDeps {
  /** The session this client shows, or null when tmux does not say. */
  shownBy: (clientPid: number) => Promise<string | null>;
  /** The user typed into `session`, from another session's cell. */
  noteTyped: (session: string, typed: Typed) => void;
  settleMs?: number;
}

export interface Typed {
  /** Epoch ms of the last key. */
  at: number;
  /** When the last Ctrl-C among them was pressed, if there was one. */
  ctrlCAt: number | null;
}

const DEFAULT_SETTLE_MS = 120;

const joined = (earlier: Typed | undefined, { at, ctrlCAt }: Typed): Typed => ({ at, ctrlCAt: ctrlCAt ?? earlier?.ctrlCAt ?? null });

export function createShownSessionWatch({ shownBy, noteTyped, settleMs = DEFAULT_SETTLE_MS }: ShownSessionDeps) {
  // A cell attached again has another client, which shows its own session.
  const elsewhere = new Map<string, { clientPid: number; session: string }>();
  // Typed since the last answer, for a session not known yet.
  const unplaced = new Map<string, Typed>();
  const pending = new Map<string, ReturnType<typeof setTimeout>>();
  const newestTicket = new Map<string, number>();
  let issued = 0;

  const knownOf = (cell: string, clientPid: number): string | undefined => {
    const known = elsewhere.get(cell);
    return known?.clientPid === clientPid ? known.session : undefined;
  };

  async function ask(cell: string, clientPid: number, ticket: number): Promise<void> {
    const shown = await shownBy(clientPid);
    if (newestTicket.get(cell) !== ticket || shown === null) return;
    const typed = unplaced.get(cell);
    unplaced.delete(cell);
    if (shown === cell) elsewhere.delete(cell);
    else if (knownOf(cell, clientPid) !== shown) {
      elsewhere.set(cell, { clientPid, session: shown });
      if (typed) noteTyped(shown, typed);
    }
  }

  /** The user typed in this cell, whose client this is. */
  function typedIn(cell: string, clientPid: number, typed: Typed): void {
    const known = knownOf(cell, clientPid);
    if (known !== undefined) noteTyped(known, typed);
    unplaced.set(cell, joined(unplaced.get(cell), typed));
    clearTimeout(pending.get(cell));
    issued += 1;
    const ticket = issued;
    newestTicket.set(cell, ticket);
    pending.set(
      cell,
      setTimeout(() => {
        pending.delete(cell);
        // Asked again after the next key.
        ask(cell, clientPid, ticket).catch(() => {});
      }, settleMs),
    );
  }

  /** The session is gone. */
  function forget(cell: string): void {
    clearTimeout(pending.get(cell));
    [elsewhere, unplaced, pending, newestTicket].forEach((map) => map.delete(cell));
  }

  return { typedIn, forget };
}
