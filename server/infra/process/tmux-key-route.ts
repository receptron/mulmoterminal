// Whether a key written to our tmux client right now reaches the program in the pane. Pure: tmux.ts
// runs the two probes, this reads them.

/** One display-message for both pane states: a mode (copy-mode takes every key itself) and input
 *  disabled (`select-pane -d`, which drops keys outside any mode). */
export const KEY_ROUTE_PANE_FORMAT = "#{pane_in_mode}|#{pane_input_off}";
/** One list-clients line per client attached to the session. */
export const KEY_ROUTE_CLIENT_FORMAT = "#{client_pid}|#{client_readonly}";

export interface PaneInput {
  inMode: boolean;
  inputOff: boolean;
}

export interface TmuxClient {
  pid: number;
  readonly: boolean;
}

/** What the probes said; a null half is a probe tmux did not answer. */
export interface KeyRoute {
  pane: PaneInput | null;
  clients: TmuxClient[] | null;
}

const DIGITS = /^\d+$/u;

export const parsePaneInput = (stdout: string): PaneInput | null => {
  const [inMode = "", inputOff = ""] = stdout.trim().split("|");
  if (!DIGITS.test(inMode) || !DIGITS.test(inputOff)) return null;
  return { inMode: Number(inMode) > 0, inputOff: inputOff !== "0" };
};

// A client whose read-only flag is not a plain "0" is counted read-only: a tmux that does not know
// the field must not read as one that takes keys.
export const parseClients = (stdout: string): TmuxClient[] =>
  stdout
    .split("\n")
    .map((line) => line.trim().split("|"))
    .filter(([pid = ""]) => DIGITS.test(pid) && Number(pid) > 0)
    .map(([pid = "", readonly = ""]) => ({ pid: Number(pid), readonly: readonly !== "0" }));

/** True when a key through the client `clientPid` reaches the pane: that client is attached to this
 *  session and not read-only, and the pane is in no mode with input on. Null when tmux did not say. */
export const keysReachPane = (route: KeyRoute, clientPid: number): boolean | null => {
  if (!route.pane || !route.clients) return null;
  const ours = route.clients.find((client) => client.pid === clientPid);
  if (!ours) return false;
  return !route.pane.inMode && !route.pane.inputOff && !ours.readonly;
};
