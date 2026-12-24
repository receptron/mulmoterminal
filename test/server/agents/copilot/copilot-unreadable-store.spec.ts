// @vitest-environment node
import { expect, it, vi } from "vitest";

const rows = vi.hoisted(() => ({ now: null as Record<string, unknown>[] | null }));
vi.mock("../../../../server/agents/sqlite-read.js", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  queryReadOnlySqlite: async () => rows.now,
}));
const { certainCopilotSessionsForCwd, listCopilotSessionsForCwd } = await import("../../../../server/agents/copilot/copilot-sessions.js");

it("takes a store that cannot be read for an empty one, but not for one who must be certain", async () => {
  expect(await listCopilotSessionsForCwd("/w")).toEqual([]);
  await expect(certainCopilotSessionsForCwd("/w")).rejects.toThrow("could not be read");
  rows.now = [{ id: "a", summary: "Fix it", updated_at: "" }];
  expect(await certainCopilotSessionsForCwd("/w")).toEqual([{ id: "a", title: "Fix it", mtimeMs: 0 }]);
});
