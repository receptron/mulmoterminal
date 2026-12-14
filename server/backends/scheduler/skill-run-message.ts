// Which agents a scheduled skill can run on here, and what its chat is sent on each. Pure.
//
// An agent is runnable only when its turn end reaches the run's recorder: claude through its Stop
// hook, codex through its rollout (codex-activity-track.ts). antigravity's arrives through a hooks
// file in the directory that may not be ours (#4026), so it is not here yet.
import type { SkillAgent } from "@mulmoclaude/core/scheduler";

export const SCHEDULED_CHAT_AGENTS = ["claude", "codex"] as const satisfies readonly SkillAgent[];

export type ScheduledChatAgent = (typeof SCHEDULED_CHAT_AGENTS)[number];

export const isScheduledChatAgent = (agent: SkillAgent): agent is ScheduledChatAgent => SCHEDULED_CHAT_AGENTS.some((runnable) => runnable === agent);

/** What a scheduled skill run sends as its first prompt. codex has no `/<slug>` command and reads
 *  only its own skills root, which mirrors the managed workspace's skills and nothing else, so it is
 *  pointed at the SKILL.md itself. */
export function scheduledSkillMessage(agent: ScheduledChatAgent, slug: string, skillFile: string): string {
  if (agent === "claude") return `/${slug}`;
  return `Use the "${slug}" skill: read ${JSON.stringify(skillFile)} and follow its instructions.`;
}
