import type { Express, Request, Response } from "express";
import { requestOriginAllowed } from "../../routes/same-origin-guard.js";
import { isRecord } from "../../../common/isRecord.js";
import type { SurvivingSession } from "../../../common/survivingSessions.js";
import { announceOnceTmuxLacks } from "../../session/cell-close-announce.js";
import { noteEndedForGood } from "../../session/ended-for-good.js";
import { noteJustEnded } from "../../session/just-ended.js";
import type { ReapSweepResult } from "../../session/reaping/reap-idle-sessions.js";

// Deps injected from index.ts so the origin guard, session-id validation, and the
// orphan-selection boundary are unit-testable without booting the server (mirrors
// gitRemote / open-dir / command-summary).
export interface TmuxRouteDeps {
  isAllowedOrigin: (origin: string | undefined, remoteAddress: string | undefined) => boolean;
  isValidSessionId: (id: string) => boolean;
  // Reap a live session (kills its pty + tmux + cleanup); a no-op without a live entry.
  /** Whether what ran in it was ended by this. */
  reapSession: (id: string) => boolean;
  hasTmux: (id: string) => boolean;
  killTmux: (id: string) => boolean;
  // Mark the live entry so its exit tells the cell the session ended (#3067); a no-op without one.
  // What it answers takes the mark back, when the session could not be ended.
  requestCellClose: (id: string) => () => void;
  // A deliberately ended session is never adopted later by a grid that did not have it open (#3055).
  markPlaced: (id: string) => void;
  // Remember the close, for a cell that connects without having heard of it (#4216).
  rememberClosed: (id: string) => void;
  /** Drops what the session has asked the user (askUser). */
  forgetQuestion: (id: string) => void;
  // Tell every grid the cell goes, for a cell with no socket to hear the exit frame (#4073).
  announceCellClose: (id: string) => void;
  // Asked without blocking the event loop; null when tmux could not answer.
  heldSessionIds: () => Promise<string[] | null>;
  // Run the same sweep the server runs at boot, and say what it did. The route used to carry the
  // decision itself, against a predicate made of permanent records — which is why it reaped almost
  // nothing (#1467). One rule now, in session/reaping/reap-idle-sessions.ts.
  sweep: () => Promise<ReapSweepResult>;
  // Every surviving tmux session, annotated for the Settings list (#1478). Injected like the rest,
  // so the route is testable without tmux, a registry or a clock.
  survivingSessions: () => Promise<SurvivingSession[]>;
  // The cadence this process actually armed, which the saved config does not tell you: the timer
  // is set once at boot and not re-armed on a POST (#2184). Injected like the rest.
  armedReapIntervalHours: () => number;
}

type EndSessionDeps = Pick<
  TmuxRouteDeps,
  "requestCellClose" | "reapSession" | "hasTmux" | "killTmux" | "markPlaced" | "rememberClosed" | "forgetQuestion" | "announceCellClose" | "heldSessionIds"
>;

/** `close` closes the cell from here. `end` is for a caller that says it is closing it. `stop` is any other: a restart, or
 *  a page that does not say, whose session may come back. */
export type SessionEnd = "close" | "end" | "stop";

/** End a session, and close its cell too on `close`; `ended` is true once no tmux session is seen, which it is not either while
 *  tmux does not answer. `wasKilled` says that this call is what ended it.
 *  `announced` settles once the close has been published, or it was decided not to publish it. */
export function endTmuxSession(deps: EndSessionDeps, id: string, how: SessionEnd): { ended: boolean; wasKilled: boolean; announced: Promise<void> } {
  const closeCell = how === "close";
  const withdraw = closeCell ? deps.requestCellClose(id) : undefined;
  const wasReaped = deps.reapSession(id); // live entry → kills pty + tmux + cleanup
  const wasKilled = (deps.hasTmux(id) && deps.killTmux(id)) || wasReaped; // orphan (e.g. post-restart) → kill directly
  if (wasKilled) noteJustEnded(id); // an orphan has no reap to say so
  const ended = !deps.hasTmux(id);
  // One that is still there goes on waiting for its cell, or keeps it: the user can end it nowhere else.
  if (ended) deps.markPlaced(id);
  else withdraw?.();
  // In this same turn: the reap has published the sessions, and a cell can connect before the announcement is out.
  if (closeCell && ended) deps.rememberClosed(id);
  if (how !== "stop" && ended) {
    deps.forgetQuestion(id);
    noteEndedForGood(id);
  }
  // tmux still holding the id after the kill outranks any later answer, a failed list included.
  return { ended, wasKilled, announced: closeCell && ended ? announceOnceTmuxLacks(id, deps.heldSessionIds, deps.announceCellClose) : Promise.resolve() };
}

export function mountTmuxRoutes(app: Express, deps: TmuxRouteDeps): void {
  // Explicit close (the cell's close button): reap NOW — kill the pty AND its tmux — instead of
  // leaving it for the disconnect grace. Works even when the WS is down, and kills a tmux
  // orphaned by a prior server restart (reap alone is a no-op without a live entry).
  //
  // `ended` is the POST-CONDITION, not "the request was accepted": both steps above can complete
  // without ending anything — `tmux kill-session` can fail — and a 200 that only means "asked" is
  // no use to the restart, which reconnects on the strength of this answer and would otherwise
  // ATTACH the very process it was asked to replace (CodeRabbit on #1920). One extra `has-session`
  // on a path taken once per close.
  //
  // `closeCell` is the one difference between the two routes below. Without it, the cell is told
  // nothing: a restart (#1918) or a token switch (#2950) calls terminate with its cell attached, and
  // that cell must stay. With it (#3067), the entry is marked BEFORE the reap, because the reap kills
  // the pty and the pty's exit is what sends the cell its frame. Either way the session is marked
  // placed, so a session nobody had open is never adopted later (#3055).
  const endSession = (howOf: (body: unknown) => SessionEnd) => (req: Request<{ id: string }>, res: Response) => {
    if (!requestOriginAllowed(req, deps.isAllowedOrigin)) return res.status(403).json({ error: "forbidden origin" });
    const id = req.params.id;
    if (!deps.isValidSessionId(id)) return res.status(400).json({ error: "invalid session id" });
    return res.json({ ok: true, ended: endTmuxSession(deps, id, howOf(req.body)).ended });
  };
  app.post(
    "/api/session/:id/terminate",
    endSession((body) => (isRecord(body) && body.closing === true ? "end" : "stop")),
  );
  // End a session AND close the cell showing it (#3067) — the counterpart of spawnBackgroundChat for
  // an agent that replaces its worker at each milestone.
  app.post(
    "/api/session/:id/close",
    endSession(() => "close"),
  );

  // Every session that outlived the server, for the Settings list (#1478). A GET, and read-only:
  // what it shows is what the other two routes act on, which is why it is mounted beside them.
  //
  // The guard is asked exactly as its neighbours ask it, and — being a safe method — EXEMPT, the
  // same way google.ts's GET /status is (#1094): a cross-site `<img>` sends no Origin header and
  // neither does a legitimate local fetch, so refusing by origin would block the second without
  // stopping the first. What keeps this list private is that a cross-origin caller cannot READ the
  // reply; the rule lives in routes/same-origin-guard.ts.
  app.get("/api/tmux/sessions", async (req, res) => {
    if (!requestOriginAllowed(req, deps.isAllowedOrigin)) return res.status(403).json({ error: "forbidden origin" });
    return res.json({ sessions: await deps.survivingSessions(), armedReapIntervalHours: deps.armedReapIntervalHours() });
  });

  // The same sweep on demand: end every session nothing is using — nobody attached, no pty of
  // ours, no output for the configured number of days. The server runs it at boot; this is the way
  // to run it without restarting.
  app.post("/api/tmux/cleanup-orphans", async (req, res) => {
    if (!requestOriginAllowed(req, deps.isAllowedOrigin)) return res.status(403).json({ error: "forbidden origin" });
    const { reaped } = await deps.sweep();
    // `killed` keeps its name: this route's answer is read by whatever anyone wired to it before.
    return res.json({ killed: reaped, killedCount: reaped.length });
  });
}
