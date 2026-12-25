// @vitest-environment node
import { expect, it, vi } from "vitest";

const held = vi.hoisted(() => new Set<string>());
vi.mock("../../../../server/session/agents-at-work.js", () => ({ heldSessions: held }));
const { isLostTerminal, lostTerminalOf, noteTerminalLost } = await import("../../../../server/session/pty/lost-terminals.js");

const terminal = () => ({ agent: "codex", cwd: "/w" }) as never;

it("keeps what was lost for as long as the session is held, and drops the rest with the next loss", () => {
  const [first, second] = [terminal(), terminal()];
  held.add("a").add("b");
  noteTerminalLost("a", first);
  noteTerminalLost("b", second);
  expect([isLostTerminal("a", first), isLostTerminal("b", second), isLostTerminal("b", first)]).toEqual([true, true, false]);
  held.delete("a");
  held.add("c");
  noteTerminalLost("c", terminal());
  expect(lostTerminalOf("a")).toBeUndefined();
  expect(lostTerminalOf("b")).toMatchObject({ agent: "codex", cwd: "/w" });
});
