// @vitest-environment node
import { describe, it, expect } from "vitest";
import path from "node:path";
import {
  activityHookEffects,
  buildPushText,
  FORM_OPEN_EVENT,
  FORM_OVER_EVENT,
  mayHoldDialog,
  IDLE_PROMPT_EVENT,
  nextHookEvent,
  pushKindFor,
  startsOrEndsTurn,
  resolveHookCwd,
  resolveHookSessionId,
} from "../../../../server/session/activity/activity-hook.js";
import { dirConfigWriteTarget } from "../../../../server/config/dir/dir-config.js";

describe("activityHookEffects", () => {
  describe("background work a turn leaves running (#3977)", () => {
    it.each([false, true])("a Stop with tasks running records them and flags nothing (active: %s)", (active) => {
      expect(activityHookEffects("Stop", active, undefined, { backgroundTasks: 2 })).toEqual([
        { kind: "background", count: 2 },
        { kind: "working", value: false },
      ]);
    });

    it("a Stop whose list is empty records none and flags done as before", () => {
      expect(activityHookEffects("Stop", false, undefined, { backgroundTasks: 0 })).toEqual([
        { kind: "background", count: 0 },
        { kind: "waiting", value: true },
        { kind: "working", value: false },
      ]);
    });

    it("a Stop with no list leaves the count alone", () => {
      expect(activityHookEffects("Stop", false, undefined, {})).toEqual(activityHookEffects("Stop", false));
    });

    it("a StopFailure records the list it carries", () => {
      expect(activityHookEffects("StopFailure", false, undefined, { backgroundTasks: 1 })).toEqual([
        { kind: "background", count: 1 },
        { kind: "working", value: false },
      ]);
    });

    it.each(["PreToolUse", "PostToolUse", "PostToolUseFailure"])("a subagent's %s does not set the main turn working", (event) => {
      expect(activityHookEffects(event, false, undefined, { subagent: true })).toEqual([]);
      expect(activityHookEffects(event, false, undefined, { subagent: false })).toEqual([{ kind: "working", value: true }]);
    });
  });

  it("UserPromptSubmit sets working regardless of active", () => {
    expect(activityHookEffects("UserPromptSubmit", true)).toEqual([{ kind: "working", value: true }]);
    expect(activityHookEffects("UserPromptSubmit", false)).toEqual([{ kind: "working", value: true }]);
  });

  // A tool call is the middle of a live turn, so it re-asserts working. This is what lets a
  // long turn recover its status after a --watch restart lost it: `working` is otherwise only
  // set at the prompt and cleared at Stop, and a stop can be an hour away. Independent of
  // `active` — the same rule as the prompt.
  it.each(["PreToolUse", "PostToolUse", "PostToolUseFailure"])("%s re-asserts working regardless of active", (event) => {
    expect(activityHookEffects(event, true)).toEqual([{ kind: "working", value: true }]);
    expect(activityHookEffects(event, false)).toEqual([{ kind: "working", value: true }]);
  });

  it("Stop on the actively-viewed pane clears working only (no attention flag)", () => {
    expect(activityHookEffects("Stop", true)).toEqual([{ kind: "working", value: false }]);
  });

  it("Stop on an inactive pane (e.g. an unfocused grid cell) flags done, then clears working", () => {
    // Regression for #321 #5-symptom: a finished on-screen grid cell was stuck idle
    // because it counted as foreground. Order matters: waiting before working.
    expect(activityHookEffects("Stop", false)).toEqual([
      { kind: "waiting", value: true },
      { kind: "working", value: false },
    ]);
  });

  it("Notification on the actively-viewed pane does nothing", () => {
    expect(activityHookEffects("Notification", true)).toEqual([]);
  });

  it("Notification on an inactive pane flags blocked", () => {
    // Regression for #321 #1: an on-screen grid cell blocked on a permission prompt
    // showed 'Working…' instead of amber because it counted as foreground.
    expect(activityHookEffects("Notification", false)).toEqual([{ kind: "dialog" }]);
  });

  it("StopFailure clears working and flags nothing, active or not (#2919)", () => {
    expect(activityHookEffects("StopFailure", true)).toEqual([{ kind: "working", value: false }]);
    expect(activityHookEffects("StopFailure", false)).toEqual([{ kind: "working", value: false }]);
  });

  it("ignores events that are neither a turn boundary nor tool activity", () => {
    // SessionStart fires before any prompt — the session exists but isn't working yet.
    expect(activityHookEffects("SessionStart", true)).toEqual([]);
    expect(activityHookEffects("PreCompact", false)).toEqual([]);
    expect(activityHookEffects("", false)).toEqual([]);
  });
});

describe("pushKindFor", () => {
  // A finished turn and a blocked one both reach the phone, and mean different things.
  it("maps a finished turn to 'finished'", () => {
    expect(pushKindFor("Stop")).toBe("finished");
  });

  // The one this feature adds: a paused turn is where the user can actually help.
  it("maps a paused turn (Notification) to 'waiting'", () => {
    expect(pushKindFor("Notification")).toBe("waiting");
  });

  it("is null for events that are neither a finish nor a block", () => {
    expect(pushKindFor("UserPromptSubmit")).toBeNull();
    expect(pushKindFor("PreToolUse")).toBeNull();
    expect(pushKindFor("SessionStart")).toBeNull();
  });
});

describe("buildPushText", () => {
  const limits = { title: 80, body: 160 };

  it("marks a finished turn with a check and shows what the agent reported", () => {
    const { title, body } = buildPushText("finished", "myrepo", "パーサの丸め誤差を修正しました", "", limits);
    expect(title).toBe("\u2705 myrepo");
    expect(body).toBe("パーサの丸め誤差を修正しました");
  });

  // The finished body is the agent's reply now, so it arrives as markdown. Left as-is the
  // newlines and indentation would eat the 160-character budget before the point lands.
  it("collapses a multi-line reply into one line", () => {
    const reply = "作業ログを追記しました。\n\n- dev-log-2026-w29.md   （3リポ分）\n- worklog.md にリンク追加";
    expect(buildPushText("finished", "myrepo", reply, "", limits).body).toBe(
      "作業ログを追記しました。 - dev-log-2026-w29.md （3リポ分） - worklog.md にリンク追加",
    );
  });

  it("collapses a multi-line waiting message too", () => {
    expect(buildPushText("waiting", "myrepo", "", "Bash を実行する\n許可が必要です", limits).body).toBe("Bash を実行する 許可が必要です");
  });

  it("flattens a markdown link to its text, keeping the URL out of the budget", () => {
    const reply = "issue [receptron/mulmoserver#81](https://github.com/receptron/mulmoserver/issues/81) を作成しました";
    expect(buildPushText("finished", "myrepo", reply, "", limits).body).toBe("issue receptron/mulmoserver#81 を作成しました");
  });

  it("keeps text verbatim when a bracket never closes into a link", () => {
    expect(buildPushText("finished", "myrepo", "配列 [0] を [未完了 のまま", "", limits).body).toBe("配列 [0] を [未完了 のまま");
  });

  it("flattens several links in one reply", () => {
    const reply = "[#1](https://x/1) と [#2](https://x/2) を閉じました";
    expect(buildPushText("finished", "myrepo", reply, "", limits).body).toBe("#1 と #2 を閉じました");
  });

  it("drops emphasis markers but keeps a leading # (it starts an issue number)", () => {
    expect(buildPushText("finished", "myrepo", "**#300 マージ完了** — done", "", limits).body).toBe("#300 マージ完了 — done");
  });

  it("treats a whitespace-only reply as absent and falls back", () => {
    expect(buildPushText("finished", "myrepo", " \n\t ", "", limits).body).toBe("タスクが完了しました");
  });

  it("marks a waiting turn with a question and quotes the hook's message", () => {
    const { title, body } = buildPushText("waiting", "myrepo", "fix the parser", "Claude needs permission to run Bash", limits);
    expect(title).toBe("\u2753 myrepo");
    // The message (what it is blocked ON) beats the prompt — that is what the user answers.
    expect(body).toBe("Claude needs permission to run Bash");
  });

  it("falls back to the prompt, then a default, when a waiting hook carries no message", () => {
    expect(buildPushText("waiting", "myrepo", "fix the parser", "", limits).body).toBe("fix the parser");
    expect(buildPushText("waiting", "myrepo", "", "  ", limits).body).toBe("\u5165\u529b\u5f85\u3061\u3067\u3059");
  });

  it("clips title and body to the limits", () => {
    const { title, body } = buildPushText("finished", "d".repeat(200), "p".repeat(400), "", limits);
    expect(title).toHaveLength(80);
    expect(body).toHaveLength(160);
  });
});

describe("resolveHookSessionId", () => {
  const UUID = "8b1f2c4e-0000-4aaa-9bbb-ccddeeff0011";
  const OTHER = "11111111-2222-4333-8444-555555555555";
  const isValidId = (id: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
  const resolve = (header: unknown, body: unknown) => resolveHookSessionId(header, body, isValidId);

  // Claude reissues its own session_id on /clear and /compact; the mulmoterminal id is
  // the one hooks must stay attributed to.
  it("prefers the mulmoterminal header over Claude's own id", () => {
    expect(resolve(UUID, OTHER)).toBe(UUID);
  });

  it("falls back to the body when no header is present", () => {
    expect(resolve(undefined, UUID)).toBe(UUID);
  });

  // The fallback used to skip the shape check the header path applied.
  it("validates the body fallback, not just the header", () => {
    expect(resolve(undefined, "not-a-uuid")).toBeNull();
    expect(resolve(undefined, "")).toBeNull();
  });

  it("falls through to the body when the header is malformed", () => {
    expect(resolve("garbage", UUID)).toBe(UUID);
  });

  // The id becomes a Firestore document id. A value with a path separator would change
  // the document's depth rather than address a session.
  it("rejects an id carrying a path separator", () => {
    expect(resolve(undefined, `${UUID}/../../other`)).toBeNull();
    expect(resolve(undefined, "a/b")).toBeNull();
  });

  it("rejects non-string sources", () => {
    for (const value of [42, true, null, undefined, { id: UUID }, [UUID]]) {
      expect(resolve(value, value)).toBeNull();
    }
  });

  it("accepts either case, since the shape check is case-insensitive", () => {
    expect(resolve(undefined, UUID.toUpperCase())).toBe(UUID.toUpperCase());
  });
});

describe("resolveHookCwd", () => {
  const spawnCwd = path.resolve("/spawn/dir");
  const liveCwd = path.resolve("/live/dir");

  // The regression this fixes: the CLI-reported cwd is the session's live directory, while the
  // PTY entry only holds the SPAWN dir. When both are present the live one must win — otherwise
  // a session that `cd`ed writes a relative file that resolves against the stale spawn dir.
  it("prefers the payload cwd over the spawn cwd", () => {
    expect(resolveHookCwd(liveCwd, spawnCwd)).toBe(liveCwd);
  });

  it("falls back to the spawn cwd when the payload carries no usable cwd", () => {
    expect(resolveHookCwd(undefined, spawnCwd)).toBe(spawnCwd);
    expect(resolveHookCwd(42, spawnCwd)).toBe(spawnCwd);
    expect(resolveHookCwd({ cwd: liveCwd }, spawnCwd)).toBe(spawnCwd);
  });

  it("is undefined when neither source names a directory", () => {
    expect(resolveHookCwd(undefined, undefined)).toBeUndefined();
    expect(resolveHookCwd(null, undefined)).toBeUndefined();
  });

  // End to end with the live-reload target: a relative `.mulmoterminal.json` write must publish
  // the directory under the payload cwd, not the spawn cwd — the two used to disagree.
  it("resolves a relative dir-config write under the payload cwd, not the spawn cwd", () => {
    const cwd = resolveHookCwd(liveCwd, spawnCwd);
    expect(dirConfigWriteTarget("Write", { file_path: ".mulmoterminal.json" }, cwd ?? null)).toBe(liveCwd);
  });
});

// #874: a subagent finishing arrives as `Notification` with `notification_type:
// "agent_completed"` — measured from a real session, where the payload carried that type and NO
// `agent_id`, so the type is the only distinguishing field. Treating every Notification as
// "blocked on you" made each finished subagent flag the cell, beep, and push while the main turn
// was still running. With 8 parallel sessions that is the reported "notification storm".
describe("Notification kinds — informational vs actually blocked (#874)", () => {
  const INFORMATIONAL = ["agent_completed", "auth_success", "elicitation_complete", "elicitation_response"];
  const ACTIONABLE = ["permission_prompt", "idle_prompt", "agent_needs_input", "elicitation_dialog"];

  it("does not push or flag for a notification that only reports something finished", () => {
    INFORMATIONAL.forEach((type) => {
      expect(pushKindFor("Notification", type)).toBeNull();
      expect(activityHookEffects("Notification", false, type)).toEqual([]);
    });
  });

  it("still pushes and flags when the agent is genuinely blocked on the user", () => {
    ACTIONABLE.forEach((type) => {
      expect(pushKindFor("Notification", type)).toBe("waiting");
      expect(activityHookEffects("Notification", false, type)).toHaveLength(1);
    });
  });

  // A dialog must be recorded even when `waiting` is already set — an unread finished turn leaves it
  // set into the next turn — so it is its own effect. The idle nudge holds no dialog: over an unread
  // turn it must leave "done" alone, so it stays a plain flag raise.
  it("raises a dialog for every actionable type except the idle nudge", () => {
    ACTIONABLE.filter((type) => type !== "idle_prompt").forEach((type) => {
      expect(activityHookEffects("Notification", false, type)).toEqual([{ kind: "dialog" }]);
    });
    expect(activityHookEffects("Notification", false, "idle_prompt")).toEqual([{ kind: "waiting", value: true }]);
    expect(activityHookEffects("Notification", true, "idle_prompt")).toEqual([]);
  });

  // A DENYLIST on purpose. Claude Code adds notification types over time and the failure modes are
  // not symmetric: one spurious ping is an annoyance, a swallowed "your agent is blocked" is the
  // thing this feature exists to prevent — and a user cannot discover a stuck session another way.
  it("notifies for a type it has never seen", () => {
    expect(pushKindFor("Notification", "some_future_type")).toBe("waiting");
    expect(activityHookEffects("Notification", false, "some_future_type")).toEqual([{ kind: "dialog" }]);
  });

  // An older Claude Code sends no type at all; those must keep notifying rather than go silent.
  it("keeps the previous behaviour when no type is sent", () => {
    expect(pushKindFor("Notification")).toBe("waiting");
    expect(activityHookEffects("Notification", false)).toEqual([{ kind: "dialog" }]);
  });

  // The type must not leak into the other events — a Stop is a finished turn regardless.
  it("leaves Stop alone", () => {
    expect(pushKindFor("Stop", "agent_completed")).toBe("finished");
  });

  // The actively-viewed pane never raises attention, whatever the type — unchanged by #874.
  it("still suppresses the flag on the active pane", () => {
    expect(activityHookEffects("Notification", true, "permission_prompt")).toEqual([]);
  });
});

// #3413: what the watch over implementers reads as "blocked on the user" — the newest hook, kept
// whether or not it moved a flag.
describe("nextHookEvent", () => {
  it("moves on with every hook, a block included", () => {
    expect(nextHookEvent(undefined, "Notification", "permission_prompt")).toBe("Notification");
    expect(nextHookEvent("Notification", "PostToolUse")).toBe("PostToolUse");
    expect(nextHookEvent("Stop", "UserPromptSubmit")).toBe("UserPromptSubmit");
    expect(nextHookEvent("UserPromptSubmit", "Notification")).toBe("Notification");
  });

  // Sent after the input box has sat idle: the user is wanted, but no dialog holds the input — so it
  // must neither read as a block nor leave an earlier one standing.
  it("keeps an idle-prompt Notification apart from one that may hold a dialog", () => {
    expect(nextHookEvent("Stop", "Notification", "idle_prompt")).toBe(IDLE_PROMPT_EVENT);
    expect(nextHookEvent("Notification", "Notification", "idle_prompt")).toBe(IDLE_PROMPT_EVENT);
    expect(nextHookEvent(IDLE_PROMPT_EVENT, "Notification", "permission_prompt")).toBe("Notification");
    expect(nextHookEvent(IDLE_PROMPT_EVENT, "Notification", "elicitation_dialog")).toBe(FORM_OPEN_EVENT);
    expect(nextHookEvent(IDLE_PROMPT_EVENT, "Notification")).toBe("Notification");
  });

  it("ends a form with its own end alone, and leaves a permission prompt under one", () => {
    expect(["elicitation_response", "elicitation_complete"].map((type) => nextHookEvent(FORM_OPEN_EVENT, "Notification", type))).toEqual([
      FORM_OVER_EVENT,
      FORM_OVER_EVENT,
    ]);
    expect(nextHookEvent(FORM_OPEN_EVENT, "Notification", "agent_completed")).toBe(FORM_OPEN_EVENT);
    expect(nextHookEvent("Notification", "Notification", "elicitation_dialog")).toBe("Notification");
    expect(nextHookEvent("PostToolUse", "Notification", "elicitation_complete")).toBe("PostToolUse");
    expect(nextHookEvent(FORM_OPEN_EVENT, "PostToolUse")).toBe("PostToolUse");
  });

  it("is not moved by a Notification that only reports something that already happened", () => {
    expect(nextHookEvent("Notification", "Notification", "agent_completed")).toBe("Notification");
    expect(nextHookEvent("PostToolUse", "Notification", "agent_completed")).toBe("PostToolUse");
    expect(nextHookEvent(undefined, "Notification", "agent_completed")).toBeUndefined();
  });
});

describe("the idle nudge over what a turn left running (#4386)", () => {
  it("moves nothing and pushes nothing by itself", () => {
    expect(activityHookEffects("Notification", false, "idle_prompt", { hasLeftovers: true })).toEqual([]);
    expect(pushKindFor("Notification", "idle_prompt", { hasLeftovers: true })).toBeNull();
  });

  it.each(["permission_prompt", "elicitation_dialog", "agent_needs_input", undefined])("does not hold back a question: %s", (type) => {
    expect(activityHookEffects("Notification", false, type, { hasLeftovers: true })).toEqual([{ kind: "dialog" }]);
    expect(pushKindFor("Notification", type, { hasLeftovers: true })).toBe("waiting");
  });
});

describe("startsOrEndsTurn", () => {
  it("is the main agent's own turn, not a subagent's call or a notification", () => {
    expect(["UserPromptSubmit", "PreToolUse", "Stop", "StopFailure"].map((event) => startsOrEndsTurn(event, {}))).toEqual([true, true, true, true]);
    expect(startsOrEndsTurn("PreToolUse", { subagent: true })).toBe(false);
    expect(startsOrEndsTurn("Notification", {})).toBe(false);
  });
});

describe("pushKindFor with background work (#3977)", () => {
  it("sends no finished push while the turn left tasks running", () => {
    expect(pushKindFor("Stop", undefined, { backgroundTasks: 1 })).toBeNull();
  });

  it("sends it once none are left, or when the Stop says nothing about them", () => {
    expect(pushKindFor("Stop", undefined, { backgroundTasks: 0 })).toBe("finished");
    expect(pushKindFor("Stop", undefined, {})).toBe("finished");
  });

  it("does not quiet a question", () => {
    expect(pushKindFor("Notification", "permission_prompt", { backgroundTasks: 1 })).toBe("waiting");
  });
});

describe("mayHoldDialog", () => {
  it("is a newest hook that reports a block, not a turn that ended or moved on", () => {
    expect(["Notification", FORM_OPEN_EVENT].map(mayHoldDialog)).toEqual([true, true]);
    ["Stop", "UserPromptSubmit", "PreToolUse", "PostToolUse", "StopFailure", "Notification:idle_prompt", FORM_OVER_EVENT, undefined].forEach((event) =>
      expect(mayHoldDialog(event), String(event)).toBe(false),
    );
  });
});
