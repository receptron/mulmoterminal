// @vitest-environment node
// The insights routes decide which repo a request may read or sync — the configured ones, the
// GitHub repos a terminal is in, and the ones already stored — and never one the query names alone.
import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import express from "express";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { emptyInsightsStore, isInsightsResponse, isInsightsReposResponse, type InsightsStore, type InsightsSyncStatus } from "../../../common/repoInsights";
import { insightsBody, mountInsightsRoutes, type InsightsRouteDeps } from "../../../server/routes/insights-routes";

const IDLE: InsightsSyncStatus = { state: "idle", error: null };
const SYNCING: InsightsSyncStatus = { state: "syncing", error: null };

const stores = new Map<string, InsightsStore>();
let started: string[] = [];
let status: InsightsSyncStatus = IDLE;

const deps: InsightsRouteDeps = {
  configuredRepos: () => ["o/configured", "gitlab.com/g/p"],
  cellRepos: async () => ["o/cell"],
  storedRepos: async () => ["o/stored"],
  readStore: async (repo) => stores.get(repo.toLowerCase()) ?? null,
  startSync: async (repo) => {
    started.push(repo);
    return IDLE;
  },
  syncStatus: () => status,
  now: () => new Date("2026-02-15T00:00:00Z"),
};

let server: Server;
let base = "";

beforeAll(async () => {
  const app = express();
  app.use(express.json());
  mountInsightsRoutes(app, deps);
  server = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", () => resolve()));
  const address: AddressInfo | string | null = server.address();
  base = typeof address === "object" && address ? `http://127.0.0.1:${String(address.port)}` : "";
});

afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

beforeEach(() => {
  stores.clear();
  started = [];
  status = IDLE;
});

const post = (body: unknown): Promise<Response> =>
  fetch(`${base}/api/github/insights/sync`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

describe("GET /api/github/insights/repos", () => {
  it("lists every allowed GitHub repo with when it was last read", async () => {
    stores.set("o/stored", { ...emptyInsightsStore("o/stored"), syncedAt: "2026-01-01T00:00:00Z" });
    const body: unknown = await (await fetch(`${base}/api/github/insights/repos`)).json();
    expect(isInsightsReposResponse(body)).toBe(true);
    expect(body).toEqual({
      repos: [
        { repo: "o/configured", syncedAt: null },
        { repo: "o/cell", syncedAt: null },
        { repo: "o/stored", syncedAt: "2026-01-01T00:00:00Z" },
      ],
    });
  });
});

describe("GET /api/github/insights", () => {
  it("serves the report for an allowed repo, in the allowed spelling", async () => {
    stores.set("o/cell", emptyInsightsStore("o/cell"));
    const res = await fetch(`${base}/api/github/insights?repo=O/Cell`);
    const body: unknown = await res.json();
    expect(res.status).toBe(200);
    expect(isInsightsResponse(body)).toBe(true);
    expect(body).toMatchObject({ repo: "o/cell", sync: IDLE, report: { repo: "o/cell", months: [] } });
  });

  it("answers null for an allowed repo with nothing stored yet", async () =>
    expect(await (await fetch(`${base}/api/github/insights?repo=o/configured`)).json()).toMatchObject({ report: null }));

  it("needs a repo, and refuses one outside the set", async () => {
    expect((await fetch(`${base}/api/github/insights`)).status).toBe(400);
    expect((await fetch(`${base}/api/github/insights?repo=evil/repo`)).status).toBe(404);
    expect((await fetch(`${base}/api/github/insights?repo=g/p`)).status).toBe(404);
  });
});

describe("POST /api/github/insights/sync", () => {
  it("starts a sync of an allowed repo and answers at once", async () => {
    const res = await post({ repo: "o/stored" });
    expect(res.status).toBe(202);
    expect(started).toEqual(["o/stored"]);
  });

  it("starts nothing for a repo outside the set", async () => {
    expect((await post({ repo: "evil/repo" })).status).toBe(404);
    expect((await post({})).status).toBe(400);
    expect(started).toEqual([]);
  });
});

describe("insightsBody", () => {
  // The sync finishes while the old file is being read: answering idle beside that file would end
  // the view's polling on the report from before the sync.
  it("still says syncing when the sync ended during the read", async () => {
    const racing: InsightsRouteDeps = {
      ...deps,
      syncStatus: () => status,
      readStore: async () => {
        status = IDLE;
        return emptyInsightsStore("o/r");
      },
    };
    status = SYNCING;
    expect((await insightsBody("o/r", racing)).sync).toEqual(SYNCING);
    expect((await insightsBody("o/r", racing)).sync).toEqual(IDLE);
  });

  it("builds the report once for one stored file and month", async () => {
    const store = emptyInsightsStore("o/r");
    const once: InsightsRouteDeps = { ...deps, readStore: async () => store };
    expect((await insightsBody("o/r", once)).report).toBe((await insightsBody("o/r", once)).report);
  });
});
