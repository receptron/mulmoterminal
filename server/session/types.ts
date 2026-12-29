// Shapes shared by the session layer: the live-PTY table, the sidebar rows those resolve
// into, and the per-session GUI records. Extracted from index.ts so the registry and the
// modules that read it can name them without importing the boot module (#548).
import type { IPty } from "node-pty";
import type { WebSocket } from "ws";
import type { WorkerStatus } from "../../common/workerStatus.js";
import type { SessionAgent } from "../../common/sessionAgent.js";
import type { OutputRelay } from "./pty/output-relay.js";
import type { OpenDialog } from "./activity/open-dialogs.js";
import type { TerminalModeTracker } from "./pty/terminal-mode-tracker.js";

export interface Activity {
  working?: boolean;
  waiting?: boolean;
  event?: string | null;
  at?: number;
  // How many background tasks the last turn left running (#3977). Absent reads as none.
  background?: number;
  // How many more of them run on with nobody waiting for them (#4386): servers, and what could not be told from one. Absent reads as none.
  unawaited?: number;
  // The last turn left tasks waited for, and its end is still to be told (activity/turn-leftovers.ts). Absent reads as not.
  resultPending?: boolean;
  // Idle by the agent's own record alone (activity/presumed-idle.ts). Absent when not.
  presumedIdle?: boolean;
  // The dialogs it is stopped on (activity/open-dialogs.ts). Absent when none.
  dialogs?: readonly OpenDialog[];
}

// A live PTY and its (possibly detached) browser socket.
export interface PtyEntry {
  term: IPty;
  ws: WebSocket | null;
  // Recent output, replayed when a browser reattaches. NOT bounded by outputBufferLimit: the
  // append leaves it up to TAIL_SLACK over so it doesn't pay for the bound per chunk (#1506).
  // Read it through boundedTail(), never raw.
  buffer: string;
  // Output queued for its next batched frame. A reattach replays `buffer`, which already
  // contains the queue, so pty-connection drops it there rather than letting it arrive twice.
  output?: OutputRelay;
  cwd: string; // the dir the PTY actually runs in (reported on reattach)
  // True when this session is the user's actively-viewed pane: the single-view open
  // session, or a focused/zoomed grid cell. Gates the attention flag — a socket being
  // attached is NOT enough (every on-screen grid cell has one), so `ws != null` can't
  // stand in for "the user is looking at THIS cell". Set at attach (by gui mode) and
  // updated by the client's `view` frame.
  active: boolean;
  // True when `term` is a tmux client (persistent): killing it only detaches, so reap
  // must kill the tmux session to actually end the program.
  tmux?: boolean;
  // tmux ATTACHED a program that was already running rather than starting one, so this pty's own
  // lifetime says nothing about whether that program got going (an exit soon after is not a launch
  // failure).
  reattached?: boolean;
  /** Tmux did not say whether that program was running already. */
  mayHaveAttached?: boolean;
  // The program runs under the exit recorder (#3272), so an exit that left no record is unexplained.
  recordsExit?: boolean;
  /** Told once the first prompt it was started with has been typed and submitted. */
  onPromptSent?: () => void;
  /** Told once it has been pasted, before its Enter. */
  onPromptPasted?: () => void;
  /** After this the first prompt is not typed any more: somebody has been asked to give it. */
  typePromptUntilMs?: number;
  // Someone asked, through `POST /api/session/:id/close`, for the session to end AND its cell to go
  // (#3067). The reap runs before the pty dies, so its exit reads as `gone` — this is what tells the
  // cell that it was the session ending, not a restart replacing it.
  closeRequested?: boolean;
  // A reattach replayed a delta tail, so the browser's screen is only as complete as that window
  // (see tmuxRedrawClient). Cleared by the first resize frame after the reattach — waiting for it
  // is the point, since that frame is where the client tells us the size it actually settled at.
  redrawPending?: boolean;
  // Repaints this socket asked for with a `redraw` frame, which it sends when the browser's cell
  // width table changes. Each runs tmux synchronously, so a socket gets a few, not a stream.
  clientRedraws?: number;
  // The size the last resize frame left the pty at, and the width held back until the agent's turn
  // ends (session/pty/held-width.ts, #2943).
  appliedSize?: { cols: number; rows: number };
  heldSize?: { cols: number; rows: number } | null;
  // DECSET/DECRST modes tracked from the PTY byte stream, for hosts with no tmux (#1972).
  // tmux-backed sessions query tmux instead (terminalModesOf); this is the non-tmux fallback.
  modeTracker?: TerminalModeTracker;
  // What is running in this PTY. Recorded at spawn because nothing else can recover it
  // later, and the phone needs it to offer input that suits the session (mulmoserver#84).
  agent: SessionAgent;
}

export interface KnownSession {
  createdAt: number;
  title: string;
}

// A GUI plugin result, deduped by uuid; the rest of the payload is opaque here.
export interface ToolResult {
  uuid: string;
  [key: string]: unknown;
}

// One entry in a session's tool-call history (Pre/PostToolUse hooks).
// The optional fields carry `| undefined` because the hook payload they are copied from
// may omit any of them, and a completed call assigns durationMs in place.
export interface ToolCall {
  toolUseId?: string | undefined;
  toolName?: string | undefined;
  toolInput?: unknown;
  toolOutput?: unknown;
  durationMs?: number | undefined;
  status: string;
  at: number;
  /** The subagent that made the call; absent for the main agent. */
  agentId?: string;
}

// A sidebar session row (resolved from disk or a pending in-memory session).
export interface SessionMeta extends WorkerStatus {
  id: string;
  title: string;
  mtime: number;
  working: boolean;
  waiting: boolean;
  /** The hook that set the current state (e.g. "Stop" | "Notification"), or null.
   *  Lets the client split `waiting` into "done, unreviewed" (Stop) vs "blocked on
   *  input" (Notification). */
  event: string | null;
  /** The account the transcript was found under (#2215); absent for the default home, so a user
   *  with no accounts gets exactly the rows they always did. */
  account?: string;
}

// Recency rank for an on-disk .jsonl, before its contents are read.
export interface DiskStat {
  kind: "disk";
  id: string;
  file: string;
  mtime: number;
  /** The directory `file` is in — one per home once accounts are configured. */
  dir: string;
  /** The account that home belongs to, or null for the default. */
  account: string | null;
}

// An in-memory session not yet persisted to disk.
export interface PendingSession extends SessionMeta {
  kind: "pending";
}
