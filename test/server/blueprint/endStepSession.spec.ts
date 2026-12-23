// @vitest-environment node
// A step's agent can ask the user (#4229), and nobody closes its cell.
import { expect, it, vi } from "vitest";

const done = vi.hoisted((): string[] => []);
vi.mock("../../../server/session/registry.js", async (original) => ({
  ...(await original<object>()),
  markSessionPlaced: (id: string) => done.push(`placed ${id}`),
}));
vi.mock("../../../server/session/asked/asked-on-host.js", async (original) => ({
  ...(await original<object>()),
  forgetQuestionOf: (id: string) => done.push(`forgot ${id}`),
}));
const { endStepSession } = await import("../../../server/blueprint/wiring.js");

it("ends the session, and drops what it asked", () => {
  endStepSession("s1", (id) => done.push(`ended ${id}`));
  expect(done).toEqual(["placed s1", "ended s1", "forgot s1"]);
});
