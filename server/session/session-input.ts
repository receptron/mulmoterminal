// Typing into a session from inside the host, for things the USER DID NOT ASK FOR.
//
// `createTerminalInputSender` is a factory because the phone's handlers are built from injected deps
// and tested that way. This is the same sender wired to the host's real tables, so a second caller
// does not get to decide again which bytes submit or which agent has a completion menu — judgements
// already made, once, in `terminalInput.ts` and `terminalSubmit.ts`.
//
// IT DOES NOT CLEAR THE INPUT BOX, and that is the one deliberate difference from the phone's
// sender. Clearing is a Ctrl-C, which throws away whatever the user has half-typed. The phone may do
// that because the user asked for that send and expects their text to be the only thing submitted
// (#572); nothing arriving on a stranger's schedule has that permission. What replaces it is
// waiting: `deliverable` in shared-app-watches.ts holds a line until the user has stopped typing.
//
// The residual, stated because it cannot be fixed from here: a draft left sitting in the box longer
// than that quiet period is submitted together with our line. The host cannot ask an agent's TUI
// whether its box is empty, so there is no check to make — only the choice between merging with a
// forgotten draft and destroying a live one, and merging is the one that loses nothing.
//
// ORDERING. Every sender of the host shares one per-session chain, the phone's too, so that a paste and its Enter are not
// split by another's. The answers to dialogs and the user's own keys are not in it.
import { isPresumedIdle } from "./activity/presumed-idle.js";
import { activity, lastHookEvent, promptCounts, promptCountWhenHostTyped, ptys } from "./registry.js";
import { ctrlCWouldExit, writeCount, writeForHost, writeToAgentPane } from "./write-to-session.js";
import { getTerminalSubmit } from "../config/config-routes.js";
import { CLEAR_BOX, canClearInputBox, createTerminalInputSender, queueOnSession } from "../backends/remoteHost/terminalInput.js";
import { CLEAR_BOX_AFTER_MS } from "../../common/chatSend.js";
import { createChatClearGate, notingPastes } from "./chat-clear-gate.js";
import { mayBeAtStartup } from "./startup-over.js";
import { inputBoxFreeAfter } from "./input-box-free.js";
import { noteBox } from "./left-in-box.js";
import { isFirstPromptDue } from "./own-text.js";
import { agentScreenText } from "./permissionPane.js";
import { standingDialogs } from "./overview/standingDialogs.js";
import { submitSequenceForAgent } from "../../common/terminalSubmit.js";

// One queue per session for everything the host types on its own account, for the chat and for the phone.
// Each alone keeps its sends in order; sharing the map is what keeps a chat message and a board
// reply (or a watch's line) to the same session from interleaving.
const hostChains = new Map<string, Promise<void>>();

/** Whether a Ctrl-C would empty the box and do nothing else (canClearInputBox), not in a session that only its record calls idle, and
 *  never within Claude Code's double-press window of the last one, where a clear would exit it (ctrl-c-exit-window.ts). */
export const hostMayClearBox = (sessionId: string): boolean =>
  canClearInputBox(ptys.get(sessionId)?.agent, activity.get(sessionId)?.working) && !isPresumedIdle(sessionId) && !ctrlCWouldExit(sessionId);

// Whether the user's senders, the chat's and the phone's, may empty a session's input box before it types (chat-clear-gate.ts):
// the rule above, where the newest hook says the box is free, and only once per turn.
const chatClear = createChatClearGate(
  {
    idle: (sessionId) => hostMayClearBox(sessionId) && inputBoxFreeAfter(lastHookEvent.get(sessionId)),
    promptCount: (sessionId) => promptCounts.get(sessionId) ?? 0,
  },
  promptCountWhenHostTyped,
);

// What ALL of them write through. Every paste uses up the idle state, whoever made it: the queue
// holds the next send only until this one's Enter, not until the turn it starts has reported, so a
// chat message queued behind a board reply would otherwise still be cleared for — a Ctrl-C into the
// turn that reply just began.
const hostWrite = notingPastes(writeForHost, chatClear);
const submitSequence = (sessionId: string): string => submitSequenceForAgent(ptys.get(sessionId)?.agent, getTerminalSubmit());
const recipient = (sessionId: string) => ptys.get(sessionId);
const sessionAgent = (sessionId: string) => ptys.get(sessionId)?.agent;

// Any dialog of the session's, a subagent's too: the Enter of a message would answer it. An agent still at its trust dialog or
// its login has reported none.
const dialogOpen = async (sessionId: string): Promise<boolean> =>
  (await mayBeAtStartup(sessionId, agentScreenText)) || (await standingDialogs(sessionId, agentScreenText)).length > 0;

/** Paste a line into a session and submit it, resolving once the Enter has gone out.
 *  Rejects when the session has no live PTY in this process, and while its first prompt is still to be typed, which waits for no
 *  other line. */
export const sendToSession = createTerminalInputSender({
  chains: hostChains,
  writeToSession: hostWrite,
  dialogOpen: async (sessionId) => isFirstPromptDue(sessionId) || (await dialogOpen(sessionId)),
  noteBox,
  recipient,
  submitSequence,
  sessionAgent,
});

// The chat view's sender (#3610). Unlike the one above it DOES empty the input box first: the user
// asked for this send, from a view that shows no terminal, and a draft left in the box would be
// submitted in front of their message. Emptying is a Ctrl-C, which mid-turn interrupts the turn —
// hence the gate. The phone's is the same (hostBindings.ts), and adds the pane it shows.
export const usersSender = {
  chains: hostChains,
  writeToSession: hostWrite,
  canClearBox: (sessionId: string) => chatClear.mayClear(sessionId),
  noteBox,
  recipient,
  submitSequence,
  sessionAgent,
};
export const sendChatToSession = createTerminalInputSender({ ...usersSender, dialogOpen });

/** As the chat's, for an answer given where no terminal is in sight: a popup over the pane would get it unseen.
 *  Without `dialogOpen`: its own check (type-answer.ts) asks for dialogs first and for the user's typing last, and must stay last. */
export const sendAnswerToSession = createTerminalInputSender({ ...usersSender, writeToSession: notingPastes(writeToAgentPane, chatClear) });

const ESCAPE = "\x1b";
const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** Stop's Ctrl-C, CLEAR_BOX_AFTER_MS after its Escape, emptying the box an interrupted Claude puts its
 *  prompt back into. Claude only: on another TUI that key is not a clear, it is how one quits. */
async function clearAfterInterrupt(sessionId: string): Promise<void> {
  const written = writeCount(sessionId);
  await pause(CLEAR_BOX_AFTER_MS);
  // The box then holds what the user has typed since.
  if (writeCount(sessionId) !== written) return;
  // Not inside the window a Ctrl-C just armed (a send's clear, a second Stop), where this would be
  // the press that exits Claude Code. A prompt it leaves in the box merges with the next message
  // (#572); that is the smaller loss.
  if (sessionAgent(sessionId) !== "claude" || ctrlCWouldExit(sessionId)) return;
  if (hostWrite(sessionId, CLEAR_BOX) === "written") noteBox(sessionId, false);
}

/** The chat's Stop (#3631): Escape, then the Ctrl-C, typed in the queue the chat's sends go through,
 *  so a send that follows is written after that Ctrl-C and its own clear is judged knowing of it
 *  (ctrl-c-exit-window.ts). Resolves with whether the Escape was written, as soon as it is. */
export function interruptChatSession(sessionId: string, isGivenUp: () => boolean = () => false): Promise<boolean> {
  return new Promise((resolve) => {
    void queueOnSession(hostChains, sessionId, async () => {
      // Whoever pressed it was told that it failed: typed now, its Ctrl-C would empty what they have typed since.
      if (isGivenUp()) return resolve(false);
      const escape = hostWrite(sessionId, ESCAPE);
      resolve(escape === "written");
      if (escape !== "refused") await clearAfterInterrupt(sessionId);
    });
  });
}
