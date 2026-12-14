// @vitest-environment node
import { describe, it, expect } from "vitest";
import { SKILL_AGENTS } from "@mulmoclaude/core/scheduler";
import { isScheduledChatAgent, scheduledSkillMessage, SCHEDULED_CHAT_AGENTS } from "../../../../server/backends/scheduler/skill-run-message.js";

describe("isScheduledChatAgent", () => {
  it("accepts claude and codex", () => {
    expect(isScheduledChatAgent("claude")).toBe(true);
    expect(isScheduledChatAgent("codex")).toBe(true);
  });

  // antigravity's turn end comes through a hooks file that may not be ours (#4026).
  it("refuses every other agent core knows", () => {
    expect(SKILL_AGENTS.filter((agent) => !isScheduledChatAgent(agent))).toEqual(["antigravity"]);
  });

  it("names only agents core can parse", () => {
    expect(SCHEDULED_CHAT_AGENTS.every((agent) => SKILL_AGENTS.includes(agent))).toBe(true);
  });
});

describe("scheduledSkillMessage", () => {
  it("sends claude the skill's slash command", () => {
    expect(scheduledSkillMessage("claude", "news", "/home/u/.claude/skills/news/SKILL.md")).toBe("/news");
  });

  it("points codex at the SKILL.md, since it cannot find a user or project skill by name", () => {
    expect(scheduledSkillMessage("codex", "news", "/home/u/.claude/skills/news/SKILL.md")).toBe(
      'Use the "news" skill: read "/home/u/.claude/skills/news/SKILL.md" and follow its instructions.',
    );
  });

  // The path is quoted as a JSON string, so a space, a quote or a backslash cannot end it early.
  it.each([
    ["a space", "/Users/me/My Projects/p/.claude/skills/news/SKILL.md"],
    ["a quote", '/tmp/say "hi"/.claude/skills/news/SKILL.md'],
    ["a Windows path", "C:\\Users\\me\\.claude\\skills\\news\\SKILL.md"],
  ])("keeps a path with %s recoverable from the message", (_label, skillFile) => {
    const message = scheduledSkillMessage("codex", "news", skillFile);
    const quoted = /^Use the "news" skill: read (".*") and follow its instructions\.$/su.exec(message)?.[1];
    expect(quoted === undefined ? undefined : JSON.parse(quoted)).toBe(skillFile);
  });
});
