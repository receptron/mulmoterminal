// @vitest-environment node
// Settings says that the server will not end a session that is kept for the work in it (#4308), as its sweep does not.
import { expect, it, vi } from "vitest";
import { takeScratchHome } from "../../../support/scratchHome.js";

const [KEPT, IDLE] = ["11111111-2222-4333-8444-555555555555", "22222222-2222-4333-8444-555555555555"];
const NOW_MS = 1_790_000_000_000;
vi.mock("../../../../server/infra/process/tmux.js", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  tmuxAttachedCountsAsync: async () => new Map(),
  tmuxListSessionIdsAsync: async () => [KEPT, IDLE],
  tmuxSessionActivityAsync: async () => new Map([KEPT, IDLE].map((id) => [id, 1])),
}));

const scratch = takeScratchHome("mt-survivors-");
const { survivingSessions } = await import("../../../../server/session/reaping/surviving-sessions.js");
const { keepForWork } = await import("../../../../server/session/kept-for-work.js");

it("lists as clearable only the one without work", async () => {
  keepForWork("spec", (session) => session === KEPT);
  const rows = await survivingSessions(NOW_MS, 1);
  scratch.release();
  expect(Object.fromEntries(rows.map(({ key, reapable }) => [key, reapable]))).toEqual({ [KEPT]: false, [IDLE]: true });
});
