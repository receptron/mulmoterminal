// Which agents a scheduled skill can run on here, and what its chat is sent on each. Pure.
//
// An agent is runnable only when its turn end reaches the run's recorder: claude through its Stop
// hook, codex through its rollout (codex-activity-track.ts), antigravity through the Stop hook in the
// directory's hooks file, which a run checks before it starts (scheduled-antigravity.ts, #4026).
import type { SkillAgent } from "@mulmoclaude/core/scheduler";
import { sanitizeDraftText } from "../../session/pty/pty-text.js";

export const SCHEDULED_CHAT_AGENTS = ["claude", "codex", "antigravity"] as const satisfies readonly SkillAgent[];

export type ScheduledChatAgent = (typeof SCHEDULED_CHAT_AGENTS)[number];

export const isScheduledChatAgent = (agent: SkillAgent): agent is ScheduledChatAgent => SCHEDULED_CHAT_AGENTS.some((runnable) => runnable === agent);

/** What a scheduled skill run sends as its first prompt. codex has no `/<slug>` command and reads
 *  only its own skills root, which mirrors the managed workspace's skills and nothing else, so it is
 *  pointed at the SKILL.md itself; antigravity is too, rather than relying on its own skill lookup. */
export function scheduledSkillMessage(agent: ScheduledChatAgent, slug: string, skillFile: string): string {
  if (agent === "claude") return `/${slug}`;
  return `Use the "${slug}" skill: read ${JSON.stringify(skillFile)} and follow its instructions.`;
}

export type SkillRunPlan = { ok: true; agent: ScheduledChatAgent; message: string } | { ok: false; error: string };

/** How a registered skill task is started, or why it cannot be. `skillFile` is the SKILL.md it was
 *  planned from; claude does not need it. A codex prompt is typed into its input box, which folds
 *  whitespace (sanitizeDraftText), so a path that typing would change is refused rather than sent
 *  pointing at another file. antigravity takes its prompt as an argument, which nothing folds. */
export function planSkillRun(task: { name: string; agent: SkillAgent }, skillFile: string | undefined): SkillRunPlan {
  const { agent, name } = task;
  if (!isScheduledChatAgent(agent)) return { ok: false, error: `skill ${name}: agent ${agent} cannot run here` };
  if (agent === "claude") return { ok: true, agent, message: scheduledSkillMessage(agent, name, "") };
  if (skillFile === undefined) return { ok: false, error: `skill ${name}: the SKILL.md it was planned from is not known` };
  const message = scheduledSkillMessage(agent, name, skillFile);
  if (agent === "codex" && sanitizeDraftText(message) !== message)
    return { ok: false, error: `skill ${name}: its path cannot be typed unchanged: ${JSON.stringify(skillFile)}` };
  return { ok: true, agent, message };
}
