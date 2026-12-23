// What the browser is told when a tmux pane enters or leaves copy-mode.
//
// Leaving it must also resync bracketed paste (#3299). While a pane is in copy-mode tmux reports
// `bracket_paste_flag` as 0, so a reattach made then restores the browser WITHOUT mode 2004 — and
// leaving copy-mode emits nothing that turns it back on. A multi-line paste then reaches the
// program as bare CRs, each one a submit.
import { sendFrame, type FrameSocket } from "../ws-frames.js";
import type { OutputRelay } from "./output-relay.js";
import { bracketedPasteSequence } from "./terminal-replay.js";
import type { PaneModeState } from "../../infra/process/tmux-pane-mode.js";
import type { PaneModeFrame } from "../../../common/paneModeFrame.js";

export interface PaneModeTarget {
  term: { pid: number };
  ws: FrameSocket | null;
  output?: Pick<OutputRelay, "flush">;
}

export interface PaneModePublishDeps {
  entryOf: (id: string) => PaneModeTarget | undefined;
  /** The program's bracketed paste as tmux sees it, or null when tmux cannot say. */
  bracketedPasteOf: (id: string) => boolean | null;
  /** Whether the browser's client was switched to another session: what it shows is then not this one's. */
  isElsewhere: (id: string, clientPid: number) => boolean;
}

/** `again`: part of it could not be asked. `elsewhere`: nothing was told, and it is still to be told. */
export type PaneModeTold = "told" | "again" | "elsewhere";

export function createPaneModePublisher(deps: PaneModePublishDeps) {
  return (id: string, { inCopyMode, atTop }: PaneModeState): PaneModeTold => {
    const entry = deps.entryOf(id);
    if (!entry) return "told";
    if (deps.isElsewhere(id, entry.term.pid)) return "elsewhere";
    // Queued output goes first: it was written before tmux is asked, and a 2004 set or reset in it
    // landing after our answer would undo it.
    entry.output?.flush();
    const frame: PaneModeFrame = { type: "paneMode", inCopyMode, atTop };
    if (!sendFrame(entry.ws, frame) || inCopyMode) return "told";
    const pasteOn = deps.bracketedPasteOf(id);
    if (pasteOn === null) return "again";
    sendFrame(entry.ws, { type: "output", data: bracketedPasteSequence(pasteOn) });
    return "told";
  };
}
