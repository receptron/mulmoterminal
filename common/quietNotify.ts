// What a session started with `notify: false` (#4046) stops alerting about. Read by the server's
// push gate and the browser's sound gate, so the phone and the speaker drop the same moments.
//
// Only a finished turn: whoever started the session is watching it, so its "done" is noise. A
// session blocked on input is kept, because answering it may need a person.
import type { NotifyKind } from "./notifyKinds.js";

export const QUIET_SILENCED_KINDS: readonly NotifyKind[] = ["finished"];

export function silencedByQuiet(kind: NotifyKind, quiet: boolean): boolean {
  return quiet && QUIET_SILENCED_KINDS.includes(kind);
}
