// What a launch form asks for besides a fresh start, in the form and in the panel that forwards it.
import type { OnScreen } from "../composables/onScreen";
import type { LaunchPick } from "./launchers";
import type { ResumeRequest } from "./resumeRequest";
import type { RunCommand } from "./runCommand";

/** `asked` is the screen when it was asked for, where that was before a wait. */
export interface LaunchEmits {
  // Attach to an existing session, in the cwd its row was listed for. `agent` says which endpoint
  // that session speaks — a worktree row reads it off the session it found, a resume row is one of
  // the picked agent's own conversations (#1417). Resuming a codex conversation as Claude would
  // connect the wrong endpoint to a live id, so neither row may leave it out.
  // `account` is the login the row was found under, so the cell can say so; the server keeps the
  // session on that login whatever is sent.
  (e: "resume", value: ResumeRequest, asked?: OnScreen): void;
  (e: "run", value: RunCommand): void;
  (e: "launch", value: LaunchPick, asked?: OnScreen): void;
}
