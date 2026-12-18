// @vitest-environment node
// The insights routes decide which repo a request may read or sync — the configured ones, the
// GitHub repos a terminal is in, and the ones already stored — and never one the query names alone.
import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import express from "express";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { readInsightsStore, storedInsightsRepos, writeInsightsStore } from "../../../server/git/insights-store";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { emptyInsightsStore, isInsightsResponse, isInsightsReposResponse, type InsightsStore, type InsightsSyncStatus } from "../../../common/repoInsights";
import { buildInsightsReport } from "../../../common/repoInsightsReport";
import { allowedRepo, insightsBody, mountInsightsRoutes, type InsightsRouteDeps } from "../../../server/routes/insights-routes";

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

  it("builds it again in a new month, and for a new file", async () => {
    const store = {
      ...emptyInsightsStore("o/r"),
      ci: { finalThrough: null, readThrough: "2026-02-10", days: { "2026-02-10": { defaultPush: { failure: 1 }, pullRequest: {}, other: {} } } },
    };
    const at = (iso: string, held: InsightsStore): InsightsRouteDeps => ({ ...deps, readStore: async () => held, now: () => new Date(iso) });
    const february = (await insightsBody("o/r", at("2026-02-15T00:00:00Z", store))).report;
    const march = (await insightsBody("o/r", at("2026-03-01T00:00:00Z", store))).report;
    expect(march).not.toBe(february);
    expect(march?.months.at(-1)?.month).toBe("2026-03");
    const replaced = { ...store };
    expect((await insightsBody("o/r", at("2026-03-01T00:00:00Z", replaced))).report).not.toBe(march);
  });
});

// Finding the repos the open terminals are in runs git in each cell's directory, so a request
// for a configured or stored repo is answered without it.
describe("allowedRepo", () => {
  const counted = (): { deps: InsightsRouteDeps; cells: () => number } => {
    let calls = 0;
    return {
      deps: {
        ...deps,
        cellRepos: async () => {
          calls += 1;
          return ["o/cell"];
        },
      },
      cells: () => calls,
    };
  };

  it("answers a configured or stored repo without asking the terminals", async () => {
    const { deps: watched, cells } = counted();
    expect(await allowedRepo("O/Configured", watched)).toBe("o/configured");
    expect(await allowedRepo("o/stored", watched)).toBe("o/stored");
    expect(cells()).toBe(0);
  });

  it("asks the terminals only for a repo found nowhere else", async () => {
    const { deps: watched, cells } = counted();
    expect(await allowedRepo("o/cell", watched)).toBe("o/cell");
    expect(await allowedRepo("o/elsewhere", watched)).toBeNull();
    expect(cells()).toBe(2);
  });

  // A store directory that cannot be listed would otherwise make every stored-only repo a 404.
  it("lets a store listing that fails reach the caller, and still shrugs off the terminals", async () => {
    const unlistable: InsightsRouteDeps = { ...deps, storedRepos: () => Promise.reject(new Error("cannot list")) };
    await expect(allowedRepo("o/stored", unlistable)).rejects.toThrow("cannot list");
    expect(await allowedRepo("o/configured", unlistable)).toBe("o/configured");
    const noCells: InsightsRouteDeps = { ...deps, cellRepos: () => Promise.reject(new Error("git gone")) };
    expect(await allowedRepo("o/cell", noCells)).toBeNull();
    expect(await allowedRepo("o/stored", noCells)).toBe("o/stored");
  });
});

describe("store failures over HTTP", () => {
  const failingApp = async (over: Partial<InsightsRouteDeps>): Promise<{ url: string; close: () => Promise<void> }> => {
    const app = express();
    app.use(express.json());
    mountInsightsRoutes(app, { ...deps, ...over });
    const listening = app.listen(0, "127.0.0.1");
    await new Promise<void>((resolve) => listening.once("listening", () => resolve()));
    const address: AddressInfo | string | null = listening.address();
    const url = typeof address === "object" && address ? `http://127.0.0.1:${String(address.port)}` : "";
    return { url, close: () => new Promise<void>((resolve) => listening.close(() => resolve())) };
  };

  it("answers 500, not an empty list or a 404, when the stores cannot be listed", async () => {
    const { url, close } = await failingApp({ storedRepos: () => Promise.reject(new Error("cannot list")) });
    try {
      expect((await fetch(`${url}/api/github/insights/repos`)).status).toBe(500);
      expect((await fetch(`${url}/api/github/insights?repo=o/stored`)).status).toBe(500);
    } finally {
      await close();
    }
  });

  it("keeps listing the other repos when one store cannot be read", async () => {
    const { url, close } = await failingApp({
      readStore: async (repo) => {
        if (repo === "o/cell") throw new Error("unreadable");
        return repo === "o/stored" ? { ...emptyInsightsStore("o/stored"), syncedAt: "2026-01-01T00:00:00Z" } : null;
      },
    });
    try {
      const body: unknown = await (await fetch(`${url}/api/github/insights/repos`)).json();
      expect(body).toEqual({
        repos: [
          { repo: "o/configured", syncedAt: null },
          { repo: "o/cell", syncedAt: null },
          { repo: "o/stored", syncedAt: "2026-01-01T00:00:00Z" },
        ],
      });
      expect((await fetch(`${url}/api/github/insights?repo=o/cell`)).status).toBe(500);
    } finally {
      await close();
    }
  });
});

// The view trusts these guards with an HTTP 200 body, so each has to refuse a malformed one.
describe("the response guards", () => {
  const report = { repo: "o/r", syncedAt: null, firstActivity: null, months: [], totals: {} };
  it.each([
    { repo: "o/r", report: null, sync: { state: "busy", error: null } },
    { repo: "o/r", report, sync: { state: "idle", error: null } },
    { repo: 5, report: null, sync: { state: "idle", error: null } },
    { report: null, sync: { state: "idle", error: null } },
  ])("isInsightsResponse refuses %j", (body) => expect(isInsightsResponse(body)).toBe(false));

  // A report the server built, minus one CI field at a time.
  const built = buildInsightsReport(emptyInsightsStore("o/r"), new Date("2026-02-15T00:00:00Z"));
  const valid = { repo: "o/r", report: built, sync: { state: "idle", error: null } };
  const without = (field: "ciDefaultBranch" | "ciPullRequests") => {
    const totals = Object.fromEntries(Object.entries(built.totals).filter(([key]) => key !== field));
    return { ...valid, report: { ...built, totals } };
  };
  it("takes a whole report, and refuses one missing a CI field", () => {
    expect(isInsightsResponse(valid)).toBe(true);
    expect(isInsightsResponse(without("ciDefaultBranch"))).toBe(false);
    expect(isInsightsResponse(without("ciPullRequests"))).toBe(false);
    const noReadThrough = Object.fromEntries(Object.entries(built).filter(([key]) => key !== "ciReadThrough"));
    expect(isInsightsResponse({ ...valid, report: noReadThrough })).toBe(false);
    expect(isInsightsResponse({ ...valid, report: { ...built, ciReadThrough: "2026-13-01" } })).toBe(false);
  });

  it("refuses a month missing a CI field", () => {
    const withMonth = buildInsightsReport(
      {
        ...emptyInsightsStore("o/r"),
        ci: { finalThrough: null, readThrough: "2026-02-10", days: { "2026-02-10": { defaultPush: { success: 1 }, pullRequest: {}, other: {} } } },
      },
      new Date("2026-02-15T00:00:00Z"),
    );
    const month = withMonth.months[0];
    if (month === undefined) throw new Error("the report has no month");
    expect(isInsightsResponse({ ...valid, report: withMonth })).toBe(true);
    ["ciDefaultBranch", "ciPullRequests"].forEach((field) => {
      const trimmed = Object.fromEntries(Object.entries(month).filter(([key]) => key !== field));
      expect(isInsightsResponse({ ...valid, report: { ...withMonth, months: [trimmed] } })).toBe(false);
    });
  });

  it.each([{ repos: [{ repo: "o/r" }] }, { repos: [{ repo: 1, syncedAt: null }] }, { repos: "o/r" }, {}])("isInsightsReposResponse refuses %j", (body) =>
    expect(isInsightsReposResponse(body)).toBe(false),
  );
});

// Wired to the real store listing: a directory in place of one store's file must not take the
// picker down, nor stop a healthy stored repo from being served.
describe("over the real store listing, with one unreadable file", () => {
  it("lists and serves the healthy stores", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "insights-routes-"));
    try {
      await writeInsightsStore({ ...emptyInsightsStore("o/good"), syncedAt: "2026-01-01T00:00:00.000Z" }, dir);
      await mkdir(path.join(dir, "o__bad.json"));
      const real: InsightsRouteDeps = { ...deps, storedRepos: () => storedInsightsRepos(dir), readStore: (repo) => readInsightsStore(repo, dir) };
      expect(await allowedRepo("o/good", real)).toBe("o/good");
      expect(await allowedRepo("o/bad", real)).toBeNull();
      expect((await insightsBody("o/good", real)).report?.syncedAt).toBe("2026-01-01T00:00:00.000Z");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
