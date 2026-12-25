// @vitest-environment node
// What the user wrote on the Overview starts a session that files and queues it (#4361).
import { beforeEach, expect, it, vi } from "vitest";
import express from "express";
import { MAX_REQUEST_CHARS } from "../../../common/workRequest.js";
import { mountWorkRequestRoute, type WorkRequestDeps } from "../../../server/routes/work-request-routes.js";
import { jsonPost, routeCall } from "../../helpers/routeCall";

const spawnSession = vi.fn<WorkRequestDeps["spawnSession"]>();
const noteUserSession = vi.fn<WorkRequestDeps["noteUserSession"]>();
const showQuietly = vi.fn<WorkRequestDeps["showQuietly"]>();
const repos = vi.fn<WorkRequestDeps["repos"]>();
const URL = "/api/work-request";

beforeEach(() => {
  spawnSession.mockReset().mockResolvedValue({ sessionId: "s-1", agent: "claude", seedRuns: true });
  repos.mockReset().mockResolvedValue(["o/app", "o/site"]);
  [noteUserSession, showQuietly].forEach((mock) => mock.mockReset());
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

function served() {
  const app = express();
  app.use(express.json());
  const isAllowedOrigin = (origin?: string): boolean => origin !== "https://elsewhere.example";
  mountWorkRequestRoute(app, { isAllowedOrigin, workspace: "/ws", repos, spawnSession, noteUserSession, showQuietly });
  return routeCall(app);
}

it("starts a session of the user's in the workspace, with the request as written and the repositories here", async () => {
  expect((await served()(URL, jsonPost({ text: "  Make it dark.\nAnd fast. " }))).status).toBe(200);
  const [agent, cwd, turn, run, account, options] = spawnSession.mock.calls[0] ?? [];
  expect([agent, cwd, run, account, options]).toEqual(["claude", "/ws", true, null, { allTools: true }]);
  expect(turn).toMatch(/^Use the mulmoterminal-request skill /);
  expect(turn).toContain("o/app, o/site");
  expect(turn?.endsWith(": Make it dark.\nAnd fast.")).toBe(true);
  expect(noteUserSession).toHaveBeenCalledWith("s-1");
  expect(showQuietly).toHaveBeenCalledWith("s-1", "claude", "/ws");
});

it("says so when no repository is here", async () => {
  repos.mockResolvedValue([]);
  await served()(URL, jsonPost({ text: "x" }));
  expect(spawnSession.mock.calls[0]?.[2]).toContain("on this machine: none. ");
});

it.each([[{}], [{ text: " \n " }], [{ text: 7 }], [{ text: "x".repeat(MAX_REQUEST_CHARS + 1) }], [[]]])("refuses %j", async (body) => {
  expect((await served()(URL, jsonPost(body))).status).toBe(400);
  expect(spawnSession).not.toHaveBeenCalled();
});

it("takes none from a page elsewhere", async () => {
  expect((await served()(URL, jsonPost({ text: "x" }, { origin: "https://elsewhere.example" }))).status).toBe(403);
  expect(spawnSession).not.toHaveBeenCalled();
});

it("says that it could not be started", async () => {
  spawnSession.mockRejectedValue(new Error("no claude"));
  expect((await served()(URL, jsonPost({ text: "x" }))).status).toBe(500);
  expect(noteUserSession).not.toHaveBeenCalled();
});
