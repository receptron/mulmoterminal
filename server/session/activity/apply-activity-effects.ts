// Applying what activityHookEffects decided, for every source of hook events (the hook route, the
// codex rollout tail). One applier so that a new kind of effect is handled once, not per source.
import type { ActivityEffect } from "./activity-hook.js";

export interface ActivityEffectDeps {
  setWorking: (id: string, working: boolean, event?: string) => void;
  setWaiting: (id: string, waiting: boolean, event?: string) => void;
  /** A dialog opened: `waiting` under the dialog label, written even over an unread mark. */
  raiseDialog: (id: string) => void;
  /** How many background tasks the turn left running (#3977), and how many more run on with nobody waiting for them (#4386). */
  setBackground: (id: string, count: number, event?: string, unawaited?: number) => void;
}

export function applyActivityEffects(deps: ActivityEffectDeps, sessionId: string, effects: readonly ActivityEffect[], event: string): void {
  effects.forEach((eff) => {
    if (eff.kind === "dialog") deps.raiseDialog(sessionId);
    else if (eff.kind === "background") deps.setBackground(sessionId, eff.count, event);
    else if (eff.kind === "working") deps.setWorking(sessionId, eff.value, event);
    else deps.setWaiting(sessionId, eff.value, event);
  });
}
