// @vitest-environment node
import { describe, it, expect } from "vitest";
import { SKILL_AGENTS } from "@mulmoclaude/core/scheduler";
import { isScheduledChatAgent, planSkillRun, scheduledSkillMessage, SCHEDULED_CHAT_AGENTS } from "../../../../server/backends/scheduler/skill-run-message.js";
import { sanitizeDraftText } from "../../../../server/session/pty/pty-text.js";

describe("isScheduledChatAgent", () => {
  // antigravity's run checks its hooks file before it starts (scheduled-antigravity.ts, #4026).
  it("accepts every agent core knows", () => {
    expect(SKILL_AGENTS.filter((agent) => !isScheduledChatAgent(agent))).toEqual([]);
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

describe("planSkillRun", () => {
  const FILE = "/home/u/.claude/skills/news/SKILL.md";

  it("starts claude with the slash command, needing no file", () => {
    expect(planSkillRun({ name: "news", agent: "claude" }, undefined)).toEqual({ ok: true, agent: "claude", message: "/news" });
  });

  it("starts codex pointed at the file it was planned from", () => {
    expect(planSkillRun({ name: "news", agent: "codex" }, FILE)).toEqual({ ok: true, agent: "codex", message: scheduledSkillMessage("codex", "news", FILE) });
  });

  it("starts antigravity pointed at the file too, rather than relying on its own skill lookup", () => {
    expect(planSkillRun({ name: "news", agent: "antigravity" }, FILE)).toEqual({
      ok: true,
      agent: "antigravity",
      message: scheduledSkillMessage("codex", "news", FILE),
    });
  });

  it("refuses codex or antigravity with no known file", () => {
    expect(planSkillRun({ name: "news", agent: "codex" }, undefined).ok).toBe(false);
    expect(planSkillRun({ name: "news", agent: "antigravity" }, undefined).ok).toBe(false);
  });

  // The prompt is typed through sanitizeDraftText, which folds whitespace: a path it would change
  // must not be sent, since codex would be told to read another file.
  it.each([
    ["two spaces", "/work/A  B/.claude/skills/news/SKILL.md"],
    ["a line separator", "/work/A\u2028B/.claude/skills/news/SKILL.md"],
    ["a no-break space", "/work/A\u00a0B/.claude/skills/news/SKILL.md"],
    ["a C1 control", "/work/A\u0085B/.claude/skills/news/SKILL.md"],
  ])("refuses a path with %s", (_label, skillFile) => {
    expect(planSkillRun({ name: "news", agent: "codex" }, skillFile).ok).toBe(false);
  });

  it.each([
    ["one space", "/Users/me/My Projects/p/.claude/skills/news/SKILL.md"],
    ["a quote", '/tmp/say "hi"/.claude/skills/news/SKILL.md'],
    ["a Windows path", "C:\\Users\\me\\.claude\\skills\\news\\SKILL.md"],
    ["non-ASCII", "/Users/me/プロジェクト/.claude/skills/news/SKILL.md"],
    ["a tab, which the quoting escapes", "/work/A\tB/.claude/skills/news/SKILL.md"],
  ])("sends a path with %s, and typing it leaves the path recoverable", (_label, skillFile) => {
    const plan = planSkillRun({ name: "news", agent: "codex" }, skillFile);
    expect(plan.ok).toBe(true);
    const typed = plan.ok ? sanitizeDraftText(plan.message) : "";
    const quoted = /^Use the "news" skill: read (".*") and follow its instructions\.$/su.exec(typed)?.[1];
    expect(quoted === undefined ? undefined : JSON.parse(quoted)).toBe(skillFile);
  });

  // antigravity's prompt is an argument, not typed, so nothing folds the spaces.
  it("sends antigravity a path that typing would change, which codex refuses", () => {
    const skillFile = "/work/A  B/.claude/skills/news/SKILL.md";
    expect(planSkillRun({ name: "news", agent: "codex" }, skillFile).ok).toBe(false);
    expect(planSkillRun({ name: "news", agent: "antigravity" }, skillFile)).toEqual({
      ok: true,
      agent: "antigravity",
      message: scheduledSkillMessage("codex", "news", skillFile),
    });
  });
});
