import { createKeySerializer } from "../infra/async/serialize-per-key.js";

/** One connection at a time per session id, from reading the session's state to placing its pty. */
export const sessionConnects = createKeySerializer();
