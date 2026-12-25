// @vitest-environment node
import { expect, it, vi } from "vitest";

const held = vi.hoisted(() => new Set<string>());
const locks = vi.hoisted(() => ({ antigravityConfirmedConversations: new Map<string, string>(), antigravityUncheckedSurvivors: new Set<string>() }));
vi.mock("../../../../server/session/agents-at-work.js", () => ({ heldSessions: held }));
vi.mock("../../../../server/session/registry.js", () => locks);
const { isLostTerminal, lostTerminalOf, noteTerminalLost } = await import("../../../../server/session/pty/lost-terminals.js");

const terminal = () => ({ agent: "antigravity", cwd: "/w" }) as never;

it("keeps what was lost for as long as the session is held, and drops the rest, its locks too, with the next loss", () => {
  const [first, second] = [terminal(), terminal()];
  held.add("a").add("b");
  noteTerminalLost("a", first);
  noteTerminalLost("b", second);
  ["a", "b"].forEach((id) => {
    locks.antigravityConfirmedConversations.set(id, "conversation");
    locks.antigravityUncheckedSurvivors.add(id);
  });
  expect([isLostTerminal("a", first), isLostTerminal("b", second), isLostTerminal("b", first)]).toEqual([true, true, false]);
  expect(lostTerminalOf("a")).toMatchObject({ agent: "antigravity", cwd: "/w" });

  held.delete("a");
  expect(lostTerminalOf("a")).toBeUndefined();
  held.add("c");
  noteTerminalLost("c", terminal());
  expect([isLostTerminal("a", first), isLostTerminal("b", second)]).toEqual([false, true]);
  expect([...locks.antigravityConfirmedConversations.keys()]).toEqual(["b"]);
  expect([...locks.antigravityUncheckedSurvivors]).toEqual(["b"]);
});
