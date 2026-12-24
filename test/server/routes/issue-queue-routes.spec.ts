// @vitest-environment node
// manageIssueQueue's route (#4308): which part of the queue each action reaches, and with whose name.
import { beforeEach, expect, it, vi } from "vitest";
import type { Express } from "express";
import type { IssueQueueOnHost } from "../../../server/queue/issue-queue.js";
import { mountIssueQueueTool } from "../../../server/routes/issue-queue-routes.js";

const CALLER = "0b7d2c1e-1111-4222-8333-944455556666";
type Handler = (req: { body: unknown; get: () => string | undefined }, res: { json: (body: { message: string }) => void }) => Promise<unknown>;

const add = vi.fn<IssueQueueOnHost["add"]>();
const drop = vi.fn<IssueQueueOnHost["drop"]>();
const list = vi.fn<IssueQueueOnHost["list"]>();

beforeEach(() => {
  add.mockReset().mockResolvedValue("added");
  drop.mockReset().mockResolvedValue("dropped");
  list.mockReset().mockResolvedValue("listed");
});

async function call(body: unknown, caller: string | undefined = CALLER): Promise<string> {
  const handlers = new Map<string, Handler>();
  const app = { post: (path: string, handler: Handler) => handlers.set(path, handler) } as unknown as Express;
  mountIssueQueueTool(app, { add, drop, list, noteStarted: vi.fn(), pass: vi.fn(), idle: vi.fn() });
  let said = "";
  await handlers.get("/api/plugin/manageIssueQueue")?.({ body, get: () => caller }, { json: ({ message }) => (said = message) });
  return said;
}

it("hands each action to the queue, with the session that asked", async () => {
  expect(await call({ action: "add", repo: "o/r", issue: 7, agent: "codex" })).toBe("added");
  expect(add).toHaveBeenCalledWith({ repo: "o/r", issue: 7, agent: "codex" }, CALLER);
  expect(await call({ action: "drop", repo: "o/r", issue: 7 })).toBe("dropped");
  expect(drop).toHaveBeenCalledWith({ repo: "o/r", issue: 7 }, CALLER);
  expect(await call({ action: "list" })).toBe("listed");
});

it.each([
  ["no action", {}, "add, list or drop"],
  ["an unknown one", { action: "clear" }, "add, list or drop"],
  ["no body", undefined, "add, list or drop"],
  ["no issue", { action: "add", repo: "o/r" }, "issue"],
  ["no repository", { action: "drop", issue: 7 }, "repo"],
])("refuses %s", async (_what, body, said) => {
  expect(await call(body)).toContain(said);
  expect([add, drop, list].flatMap((fn) => fn.mock.calls)).toEqual([]);
});

it("refuses a caller that is no session", async () => {
  expect(await call({ action: "list" }, "")).toContain("only from a MulmoTerminal terminal");
  expect(list).not.toHaveBeenCalled();
});

it("says why nothing was changed when the queue cannot be saved", async () => {
  add.mockRejectedValue(new Error("no space"));
  expect(await call({ action: "add", repo: "o/r", issue: 7 })).toContain("no space");
});
