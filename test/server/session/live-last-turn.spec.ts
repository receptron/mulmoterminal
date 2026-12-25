// @vitest-environment node
import { afterEach, expect, it } from "vitest";
import { noteClientLost } from "../../../server/session/agents-at-work.js";
import { liveTurnReader } from "../../../server/session/live-last-turn.js";
import { ptys } from "../../../server/session/registry.js";

const SESSION = "11111111-2222-4333-8444-555555555555";
const opened = (agent: string): void => void ptys.set(SESSION, { agent, cwd: "/w" } as never);
afterEach(() => void ptys.delete(SESSION));

it("refuses a session that does not run, and one that keeps no conversation", () => {
  expect(liveTurnReader(SESSION)).toContain("is not running");
  opened("shell");
  expect(liveTurnReader(SESSION)).toContain("cannot be read yet");
});

it("reads an agent that goes on in tmux after its terminal here was lost", () => {
  opened("codex");
  noteClientLost(SESSION);
  ptys.delete(SESSION);
  expect(liveTurnReader(SESSION)).toBeTypeOf("function");
});
