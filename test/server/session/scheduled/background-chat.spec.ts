// @vitest-environment node
import { describe, it, expect } from "vitest";
import { backgroundChatMessage, parseBackgroundChat, spawnModeFor } from "../../../../server/session/scheduled/background-chat.js";

const SESSION = "11111111-2222-3333-4444-555555555555";
const ok = (body: unknown) => {
  const parsed = parseBackgroundChat(body);
  if (!parsed.ok) throw new Error(`expected a request, got: ${parsed.message}`);
  return parsed.request;
};

// The body comes from an agent tool call, so it is whatever a model produced. Every field
// has to read as absent unless it is exactly what we accept.
describe("parseBackgroundChat", () => {
  it("accepts a plain message and defaults the rest", () => {
    expect(ok({ message: "look at the failing test" })).toEqual({
      agent: "claude",
      draft: false,
      draftInChat: false,
      project: null,
      collection: null,
      hidden: false,
      notify: true,
      reveal: true,
      message: "look at the failing test",
      guiGroups: null,
    });
  });

  // A NAME, not display text: what a cell wears comes from the server's own resolution of this
  // slug against the project's collections (#2020). Shape is all that is checked here — whether it
  // names a real collection depends on the project the spawn lands in, decided after this.
  it("keeps a well-formed collection slug and drops anything that is not one", () => {
    expect(ok({ message: "go", collection: "invoices" }).collection).toBe("invoices");
    expect(ok({ message: "go", collection: "../../etc/passwd" }).collection).toBeNull();
    expect(ok({ message: "go", collection: "a/b" }).collection).toBeNull();
    expect(ok({ message: "go", collection: "" }).collection).toBeNull();
    expect(ok({ message: "go", collection: 7 }).collection).toBeNull();
  });

  it("trims the message", () => {
    expect(ok({ message: "  spaced  " }).message).toBe("spaced");
  });

  // Every agent the UI offers has to survive the parse, or the toggle silently spawns claude.
  it("keeps an agent it hosts, and falls back to claude for one it does not", () => {
    expect(ok({ message: "go", agent: "codex" }).agent).toBe("codex");
    expect(ok({ message: "go", agent: "antigravity" }).agent).toBe("antigravity");
    expect(ok({ message: "go", agent: "gpt-9" }).agent).toBe("claude");
  });

  describe("rejection", () => {
    const rejected = (body: unknown) => {
      const parsed = parseBackgroundChat(body);
      expect(parsed.ok).toBe(false);
      return parsed.ok ? "" : parsed.message;
    };

    it("refuses a missing, empty or whitespace-only message", () => {
      // Spawning on an empty message would leave the user an idle session with no task.
      expect(rejected({})).toMatch(/`message` is required/);
      expect(rejected({ message: "" })).toMatch(/`message` is required/);
      expect(rejected({ message: "   " })).toMatch(/`message` is required/);
    });

    it("refuses a message that is not a string", () => {
      for (const message of [42, ["hi"], null, { text: "hi" }]) {
        expect(rejected({ message })).toMatch(/`message` is required/);
      }
    });

    it("refuses a body that is not an object", () => {
      for (const body of [null, undefined, "just a string", 42, []]) {
        expect(rejected(body)).toMatch(/`message` is required/);
      }
    });
  });

  // Unlike every other field, a malformed `guiGroups` refuses the request: reading it as absent
  // would spawn with EVERY tool a session whose caller asked for fewer (#3033).
  describe("guiGroups", () => {
    const refusal = (body: unknown): string => {
      const parsed = parseBackgroundChat(body);
      return parsed.ok ? "" : parsed.message;
    };

    it("is null — every tool — when absent or null", () => {
      expect(ok({ message: "m" }).guiGroups).toBeNull();
      expect(ok({ message: "m", guiGroups: null }).guiGroups).toBeNull();
    });

    it("keeps a list of known groups, deduplicated, and an empty list as empty", () => {
      expect(ok({ message: "m", guiGroups: ["render", "data", "render"] }).guiGroups).toEqual(["render", "data"]);
      expect(ok({ message: "m", guiGroups: [] }).guiGroups).toEqual([]);
    });

    it("accepts it for claude, including an unknown agent that falls back to claude", () => {
      expect(ok({ message: "m", agent: "claude", guiGroups: ["media"] }).guiGroups).toEqual(["media"]);
      expect(ok({ message: "m", agent: "gpt-9", guiGroups: ["media"] }).guiGroups).toEqual(["media"]);
    });

    it("refuses anything that is not a list of known groups", () => {
      for (const guiGroups of ["render", ["render", "everything"], [1], { render: true }, true, [null]]) {
        expect(refusal({ message: "m", guiGroups })).toMatch(/`guiGroups` must be a list of tool groups/);
      }
    });

    it("accepts it for codex and copilot, which take their GUI MCP per spawn as claude does", () => {
      for (const agent of ["codex", "copilot"]) {
        expect(ok({ message: "m", agent, guiGroups: ["render"] }).guiGroups).toEqual(["render"]);
      }
    });

    // Ignoring it would spawn the very full-toolset session the caller was trying to avoid.
    it("refuses it for every agent that reads its groups from a file in the directory", () => {
      for (const agent of ["antigravity", "grok", "muse", "cursor"]) {
        expect(refusal({ message: "m", agent, guiGroups: [] })).toMatch(/supported for claude, codex, copilot only/);
        expect(ok({ message: "m", agent }).guiGroups).toBeNull();
      }
    });
  });

  describe("flags", () => {
    it("takes draft only when it is exactly true", () => {
      // A model may pass "true" or 1; anything but the boolean must run the prompt
      // rather than silently leaving it unsent in the input box.
      expect(ok({ message: "m", draft: true }).draft).toBe(true);
      expect(ok({ message: "m", draft: "true" }).draft).toBe(false);
      expect(ok({ message: "m", draft: 1 }).draft).toBe(false);
      expect(ok({ message: "m" }).draft).toBe(false);
    });

    it("takes draftInChat only with a claude draft", () => {
      expect(ok({ message: "m", draft: true, draftInChat: true }).draftInChat).toBe(true);
      expect(ok({ message: "m", draftInChat: true }).draftInChat).toBe(false);
      expect(ok({ message: "m", draft: true, draftInChat: "yes" }).draftInChat).toBe(false);
      expect(ok({ message: "m", draft: true, draftInChat: true, agent: "codex" }).draftInChat).toBe(false);
      expect(ok({ message: "m", draft: true }).draftInChat).toBe(false);
    });

    it("takes hidden only when it is exactly true", () => {
      expect(ok({ message: "m", hidden: true }).hidden).toBe(true);
      expect(ok({ message: "m", hidden: "yes" }).hidden).toBe(false);
    });

    it("turns notify off only when it is exactly false (#4046)", () => {
      expect(ok({ message: "m", notify: false }).notify).toBe(false);
      [true, undefined, null, 0, "false", "no", {}].forEach((notify) => expect(ok({ message: "m", notify }).notify).toBe(true));
    });

    it("keeps the view off the new cell only when reveal is exactly false (#4046)", () => {
      expect(ok({ message: "m", reveal: false }).reveal).toBe(false);
      [true, undefined, null, 0, "false", "no", {}].forEach((reveal) => expect(ok({ message: "m", reveal }).reveal).toBe(true));
    });

    it("takes codex only for that exact string, and defaults to claude", () => {
      expect(ok({ message: "m", agent: "codex" }).agent).toBe("codex");
      expect(ok({ message: "m", agent: "Codex" }).agent).toBe("claude");
      expect(ok({ message: "m", agent: "gpt" }).agent).toBe("claude");
      expect(ok({ message: "m" }).agent).toBe("claude");
    });
  });
});

describe("spawnModeFor", () => {
  it("runs a claude prompt by default", () => {
    expect(spawnModeFor("claude", false)).toBe("claude-run");
  });

  it("drafts a claude prompt when asked", () => {
    expect(spawnModeFor("claude", true)).toBe("claude-draft");
  });

  it("leaves a claude draft with the page when asked, and only a draft", () => {
    expect(spawnModeFor("claude", true, true)).toBe("claude-chat-draft");
    expect(spawnModeFor("claude", false, true)).toBe("claude-run");
    expect(spawnModeFor("codex", true, true)).toBe("codex-run");
  });

  it("runs a codex prompt whether or not a draft was asked for", () => {
    // codex has no editable-draft path — no stable TUI ready-marker to type against —
    // so a codex draft has to become a run rather than nothing at all.
    expect(spawnModeFor("codex", false)).toBe("codex-run");
    expect(spawnModeFor("codex", true)).toBe("codex-run");
  });
});

describe("backgroundChatMessage", () => {
  it("says the codex session is already running", () => {
    const text = backgroundChatMessage("codex", false, SESSION);
    expect(text).toContain(SESSION);
    expect(text).toMatch(/auto-running/);
  });

  it("says a draft is waiting for the user rather than running", () => {
    // The caller decides what to tell the user next, so a draft must not read as started.
    const text = backgroundChatMessage("claude", true, SESSION);
    expect(text).toMatch(/prefilled/);
    expect(text).not.toMatch(/runs in parallel/);
  });

  it("says a claude run is working in parallel", () => {
    const text = backgroundChatMessage("claude", false, SESSION);
    expect(text).toMatch(/runs in parallel/);
    expect(text).not.toMatch(/prefilled/);
  });

  it("always carries the session id, which is how the caller reopens it", () => {
    for (const [agent, draft] of [
      ["claude", false],
      ["claude", true],
      ["codex", false],
    ] as const) {
      expect(backgroundChatMessage(agent, draft, SESSION)).toContain(SESSION);
    }
  });
});
