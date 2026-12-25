// @vitest-environment node
// The Overview's buttons on the issue queue (#4308). They speak for the user, so a page elsewhere may not press them.
import { beforeEach, expect, it, vi } from "vitest";
import express from "express";
import { mountIssueQueuePage, type IssueQueuePage } from "../../../server/routes/issue-queue-routes.js";
import { jsonPost, routeCall } from "../../helpers/routeCall";

const startHeld = vi.fn<IssueQueuePage["startHeld"]>();
const takeOut = vi.fn<IssueQueuePage["takeOut"]>();
const markSeen = vi.fn<IssueQueuePage["markSeen"]>();

beforeEach(() => {
  startHeld.mockReset().mockResolvedValue(true);
  takeOut.mockReset().mockResolvedValue(true);
  markSeen.mockReset().mockResolvedValue(true);
});

function served() {
  const app = express();
  app.use(express.json());
  mountIssueQueuePage(app, {
    queue: { items: async () => [], startHeld, takeOut, markSeen },
    isAllowedOrigin: (origin?: string) => origin !== "https://elsewhere.example",
  });
  return routeCall(app);
}

const ISSUE = { repo: "o/r", issue: 7, revision: "as seen" };

it("starts one, takes one out, and notes one as seen", async () => {
  const call = served();
  expect((await call("/api/issue-queue/start", jsonPost(ISSUE))).status).toBe(200);
  expect(startHeld).toHaveBeenCalledWith(ISSUE);
  expect(takeOut).not.toHaveBeenCalled();
  expect((await call("/api/issue-queue/drop", jsonPost(ISSUE))).status).toBe(200);
  expect(takeOut).toHaveBeenCalledWith(ISSUE);
  expect(markSeen).not.toHaveBeenCalled();
  expect((await call("/api/issue-queue/seen", jsonPost(ISSUE))).status).toBe(200);
  expect(markSeen).toHaveBeenCalledWith(ISSUE);
});

it("says that the issue has moved on, and that the queue could not be saved", async () => {
  const call = served();
  startHeld.mockResolvedValue(false);
  expect((await call("/api/issue-queue/start", jsonPost(ISSUE))).status).toBe(409);
  takeOut.mockRejectedValue(new Error("no space"));
  expect((await call("/api/issue-queue/drop", jsonPost(ISSUE))).status).toBe(500);
});

const NO_REPOS = ["", " ", "o", "o/r/extra", "o/-r x", "o/r ", "github.com/o/r", "gitlab.com/o/r"].map((repo) => ({ ...ISSUE, repo }));
it.each([{}, { repo: "o/r", issue: 7 }, { ...ISSUE, issue: "7" }, { ...ISSUE, repo: 1 }, { ...ISSUE, revision: 1 }, ...NO_REPOS])(
  "refuses %o",
  async (body) => {
    expect((await served()("/api/issue-queue/start", jsonPost(body))).status).toBe(400);
    expect(startHeld).not.toHaveBeenCalled();
  },
);

it("refuses another site's page", async () => {
  const call = served();
  expect((await call("/api/issue-queue/start", jsonPost(ISSUE, { origin: "https://elsewhere.example" }))).status).toBe(403);
  expect((await call("/api/issue-queue/drop", jsonPost(ISSUE, { origin: "https://elsewhere.example" }))).status).toBe(403);
  expect((await call("/api/issue-queue/seen", jsonPost(ISSUE, { origin: "https://elsewhere.example" }))).status).toBe(403);
  expect([startHeld, takeOut, markSeen].flatMap((fn) => fn.mock.calls)).toEqual([]);
});
