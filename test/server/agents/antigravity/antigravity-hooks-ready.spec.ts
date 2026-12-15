// @vitest-environment node
import { describe, it, expect } from "vitest";
import { antigravityHooksReadiness } from "../../../../server/agents/antigravity/antigravity-hooks-ready.js";
import { ANTIGRAVITY_HOOK_NAME, mergeAntigravityHooks, ourAntigravityHook } from "../../../../server/agents/antigravity/antigravity-hooks-file.js";

const withOurs = (rest: Record<string, unknown> = {}): Record<string, unknown> => ({ ...rest, [ANTIGRAVITY_HOOK_NAME]: ourAntigravityHook() });

const reasonOf = (parsed: unknown, platform: NodeJS.Platform = "darwin"): string | null => {
  const readiness = antigravityHooksReadiness(parsed, platform);
  return readiness.ok ? null : readiness.reason;
};

describe("antigravityHooksReadiness", () => {
  it("is ready when the file carries our current entry", () => {
    expect(antigravityHooksReadiness(withOurs(), "darwin")).toEqual({ ok: true });
    expect(antigravityHooksReadiness(withOurs(), "linux")).toEqual({ ok: true });
  });

  it("is ready for exactly what the spawn's merge writes, beside the user's well-formed hooks", () => {
    const users = { mine: { enabled: true, Stop: [{ type: "command", command: "echo done" }], PreToolUse: [{ matcher: "*", hooks: [] }] } };
    expect(antigravityHooksReadiness(mergeAntigravityHooks(users), "darwin")).toEqual({ ok: true });
  });

  it("refuses on Windows, where the hooks are never written", () => {
    expect(reasonOf(withOurs(), "win32")).toMatch(/Windows/u);
  });

  it.each([
    ["null (a file that is not JSON)", null],
    ["an array", []],
    ["a string", "hooks"],
    ["a number", 3],
    ["undefined", undefined],
  ])("refuses a file that is %s", (_label, parsed) => {
    expect(reasonOf(parsed)).toMatch(/not a JSON object/u);
  });

  it("refuses a file without our entry, including an empty one", () => {
    expect(reasonOf({})).toMatch(/no current "mulmoterminal" entry/u);
    expect(reasonOf({ mine: { Stop: [] } })).toMatch(/no current/u);
  });

  it("refuses our entry when it is stale or disabled", () => {
    const ours = ourAntigravityHook();
    expect(reasonOf({ [ANTIGRAVITY_HOOK_NAME]: { ...ours, enabled: false } })).toMatch(/no current/u);
    expect(reasonOf({ [ANTIGRAVITY_HOOK_NAME]: { ...ours, Stop: [] } })).toMatch(/no current/u);
    expect(reasonOf({ [ANTIGRAVITY_HOOK_NAME]: "mulmoterminal" })).toMatch(/no current/u);
  });

  // The one rejection measured against agy: a matcherless event wrapped like PreToolUse's.
  it.each([
    ["wrapped like a matcher event", { Stop: [{ hooks: [{ type: "command", command: "echo" }] }] }],
    ["a handler with no command", { PreInvocation: [{ type: "command" }] }],
    ["a handler whose command is not a string", { Stop: [{ type: "command", command: ["echo"] }] }],
    ["a handler that is not an object", { Stop: ["echo"] }],
    ["wrapped on SessionStart, which we do not install", { SessionStart: [{ hooks: [{ type: "command", command: "echo" }] }] }],
    ["wrapped on PostInvocation, which we do not install", { PostInvocation: [{ hooks: [{ type: "command", command: "echo" }] }] }],
  ])("refuses a user entry %s, naming it", (_label, entry) => {
    expect(reasonOf(withOurs({ theirs: entry }))).toBe('the hooks file entry "theirs" has a handler with no command');
  });

  it("leaves alone what has not been measured: other events, non-array events, non-object entries", () => {
    const others = {
      matcherEvent: { PreToolUse: [{ matcher: "*", hooks: [{ type: "command", command: "x" }] }] },
      oddStop: { Stop: "echo" },
      note: "a comment someone left",
      empty: { Stop: [] },
    };
    expect(antigravityHooksReadiness(withOurs(others), "darwin")).toEqual({ ok: true });
  });
});
