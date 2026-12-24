// Whether a key written to our tmux client right now reaches the program in the pane. Pure: tmux.ts
// runs the two probes, this reads them.
import { EXIT_RECORDER_NAME } from "./tmux-pane-exit.js";

/** One display-message for both pane states: a mode (copy-mode takes every key itself) and input
 *  disabled (`select-pane -d`, which drops keys outside any mode). */
export const KEY_ROUTE_PANE_FORMAT = "#{pane_in_mode}|#{pane_input_off}";
/** One list-clients line per client attached to the session. The key table is "root" unless a
 *  prefix (or another table) is pending, which would take the next key as a tmux command. */
export const KEY_ROUTE_CLIENT_FORMAT = "#{client_pid}|#{client_readonly}|#{client_key_table}";
const ROOT_KEY_TABLE = "root";

/** How many panes the session has, and whether the one that takes the keys was started by the exit recorder for this
 *  session (tmux-pane-exit.ts). One the user opened was not, even with the session's name in its command. */
const IS_RECORDER = `#{m:*${EXIT_RECORDER_NAME}*#{session_name}*,#{pane_start_command}}`;
export const AGENT_PANE_FORMAT = `#{window_panes}|#{session_windows}|${IS_RECORDER}`;

const isEqual = (field: string, value: string): string => `#{==:#{${field}},${value}}`;

// A tmux before the check of its own that refuses a dead pane may crash on a write to one.
const TAKES_INPUT = `#{&&:${isEqual("pane_input_off", "0")},${isEqual("pane_dead", "0")}}`;

/** "1" when the agent's pane is alone there and takes keys: for tmux to judge in the step that writes, since what a probe
 *  said may have changed by then. Known by the recorder, which every agent's pane is started by. */
export const AGENT_PANE_OPEN_FORMAT = [
  isEqual("window_panes", "1"),
  isEqual("session_windows", "1"),
  isEqual("pane_in_mode", "0"),
  TAKES_INPUT,
  IS_RECORDER,
].reduce((all, one) => `#{&&:${all},${one}}`);

/** "1" when what is written to the pane reaches the agent. Beside or after it there may be a shell of the user's. */
export const AGENT_READS_FORMAT = `#{&&:${TAKES_INPUT},${IS_RECORDER}}`;

/** "1" when the pane is the agent's and it has not ended: tmux can be set to keep the pane of one that has. */
export const IS_AGENTS_PANE_FORMAT = `#{&&:${isEqual("pane_dead", "0")},${IS_RECORDER}}`;

/** "1" when what is written to the pane reaches a program the user has beside the agent. */
export const BESIDE_AGENT_READS_FORMAT = `#{&&:${TAKES_INPUT},#{?${IS_RECORDER},0,1}}`;

/** "1" when what is written to the pane reaches a program. */
export const PANE_READS_FORMAT = TAKES_INPUT;

/** The keys go to the agent's pane, and no other is there to share them. A lone pane may be the user's own shell, left
 *  when the agent's has ended, so it is known by its command where `isRecorded` says that the agent's names the session. */
export const isAgentPaneAlone = (stdout: string, isRecorded: boolean): boolean => {
  const [panes, windows, isRecorder] = stdout.trim().split("|");
  return panes === "1" && windows === "1" && (!isRecorded || isRecorder === "1");
};

export interface PaneInput {
  inMode: boolean;
  inputOff: boolean;
}

export interface TmuxClient {
  pid: number;
  readonly: boolean;
  keyTable: string;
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
    .map(([pid = "", readonly = "", keyTable = ""]) => ({ pid: Number(pid), readonly: readonly !== "0", keyTable }));

/** True when a key through the client `clientPid` reaches the pane: that client is attached to this
 *  session, not read-only and with no prefix pending, and the pane is in no mode with input on.
 *  Null when tmux did not say. */
export const keysReachPane = (route: KeyRoute, clientPid: number): boolean | null => {
  if (!route.pane || !route.clients) return null;
  const ours = route.clients.find((client) => client.pid === clientPid);
  if (!ours) return false;
  return !route.pane.inMode && !route.pane.inputOff && !ours.readonly && ours.keyTable === ROOT_KEY_TABLE;
};
