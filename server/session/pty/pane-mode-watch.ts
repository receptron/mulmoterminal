// Whether a pane is in tmux copy-mode, told to the browser so it can say why typing does nothing —
// and whether that copy-mode has reached the top, where the browser offers the conversation (#3649).
//
// A pane whose program asks for no mouse reports (a shell, Codex's inline screen) goes into
// copy-mode on a wheel-up or a drag, and from then on every key goes to tmux: under `mode-keys vi`
// hjkl move a cursor and other letters vanish (#2207). tmux announces none of this, so the state
// is ASKED for — and only after input to that pane, the browser's or the host's, because input is
// the only thing that moves a pane in or out of the mode. Idle sessions cost nothing, however many there are.

import type { PaneModeTold } from "./pane-mode-publish.js";
import { samePaneModeState, type PaneModeState } from "../../infra/process/tmux-pane-mode.js";

export interface PaneModeWatchDeps {
  /** tmux's answer for the session, or null when it cannot say. */
  modeOf: (id: string) => Promise<PaneModeState | null>;
  /** Hand the new state to whoever is showing this session. */
  publish: (id: string, state: PaneModeState) => PaneModeTold;
  settleMs?: number;
}

// Long enough that typing a word costs one probe rather than one per key, short enough that the
// banner is up before the second key of a confused retry.
const DEFAULT_SETTLE_MS = 120;

// Bounded: a tmux that does not know the paste flag never says it.
const MAX_RETELLS = 3;

export function createPaneModeWatch(deps: PaneModeWatchDeps) {
  const settleMs = deps.settleMs ?? DEFAULT_SETTLE_MS;
  const pending = new Map<string, ReturnType<typeof setTimeout>>();
  const published = new Map<string, PaneModeState>();
  // A probe is an await long, so a slow answer can land after a newer one. Counted across the
  // process for the reason tmux-size-sync gives: a forgotten id can never reissue a live ticket.
  const newestTicket = new Map<string, number>();
  let issued = 0;
  const retells = new Map<string, number>();

  async function probe(id: string, ticket: number): Promise<void> {
    const state = await deps.modeOf(id);
    if (newestTicket.get(id) !== ticket || state === null) return;
    if (samePaneModeState(published.get(id), state)) return;
    published.set(id, state);
    const told = deps.publish(id, state);
    if (told === "again") return tellAgain(id);
    retells.delete(id);
    // Asked again at the next input: that is when the browser may be back.
    if (told === "elsewhere") published.delete(id);
  }

  function tellAgain(id: string): void {
    const count = (retells.get(id) ?? 0) + 1;
    if (count > MAX_RETELLS) {
      retells.delete(id);
      return;
    }
    retells.set(id, count);
    published.delete(id);
    requestCheck(id);
  }

  /** Call after input to the pane; only the last of a burst is probed. */
  function requestCheck(id: string): void {
    clearTimeout(pending.get(id));
    issued += 1;
    const ticket = issued;
    newestTicket.set(id, ticket);
    pending.set(
      id,
      setTimeout(() => {
        pending.delete(id);
        // A probe that throws leaves the banner as it was; the next input asks again.
        probe(id, ticket).catch(() => {});
      }, settleMs),
    );
  }

  /** A new socket starts from "not in copy-mode", so whatever the old one was told is void. */
  function requestFreshCheck(id: string): void {
    published.delete(id);
    requestCheck(id);
  }

  /** The session is gone for good. */
  function forget(id: string): void {
    clearTimeout(pending.get(id));
    pending.delete(id);
    published.delete(id);
    retells.delete(id);
    newestTicket.delete(id);
  }

  // Exists so "a reap frees the state" is tested rather than asserted — nothing in the app reads it.
  const trackedSessionCount = (): number => newestTicket.size;

  return { requestCheck, requestFreshCheck, forget, trackedSessionCount };
}
