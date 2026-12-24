// Whether a session is past the screens its agent may show before its first hook (agent-startup.ts), for what the host types.
// An Enter the user typed there may have gone to a popup over the agent's pane, and tmux does not say which. So it lets the
// host type only once something of the agent's own shows that the screen is gone, or a hook came.
import { antigravityMayAskTrust } from "../agents/antigravity/antigravity-trust.js";
import { ptys } from "./registry.js";
import { atStartupScreen, isEnteredAtStartup, noteStartupOver } from "./agent-startup.js";
import { dismissedOn } from "./overview/dismissedDialog.js";
import { isWrittenByName } from "./write-to-session.js";

async function isShownOver(sessionId: string, screenOf: (sessionId: string) => Promise<string | null>): Promise<boolean> {
  const entry = ptys.get(sessionId);
  // Its client is lost, so nothing can be typed or seen. The screen is there for whoever attaches next.
  if (!entry) return false;
  // Written to through our client, the text goes where that Enter went.
  if (!isWrittenByName(sessionId)) return true;
  // Its trust question has no numbers to tell it from its input box by, but the answer is in its settings.
  if (entry.agent === "antigravity") return !antigravityMayAskTrust(entry.cwd);
  const isGone = dismissedOn(await screenOf(sessionId).catch(() => null)) === true;
  return isGone && ptys.get(sessionId) === entry;
}

/** Whether what the host types could answer a startup screen. */
export async function mayBeAtStartup(sessionId: string, screenOf: (sessionId: string) => Promise<string | null>): Promise<boolean> {
  if (atStartupScreen(sessionId)) return true;
  if (!isEnteredAtStartup(sessionId)) return false;
  if (!(await isShownOver(sessionId, screenOf))) return true;
  noteStartupOver(sessionId);
  return false;
}
