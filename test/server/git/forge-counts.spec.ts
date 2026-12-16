// @vitest-environment node
import { describe, it, expect, vi } from "vitest";
import type { Express } from "express";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { createForgeCountsReader, FORGE_COUNTS_TTL_MS, mountForgeCountsRoute, type ForgeCountsDeps } from "../../../server/git/forge-counts.js";
import type { RemoteForge } from "../../../server/git/forge-host.js";
import { FORGE_COUNTS_POLL_MS } from "../../../common/forgeCounts.js";
import type { GhResult } from "../../../server/git/gh.js";

const repo = (name: string): RemoteForge => ({ host: "github.com", kind: "github", path: `owner/${name}`, webUrl: `https://github.com/owner/${name}` });
const answer = (issues: number, pullRequests: number): GhResult => ({
  ok: true,
  stdout: JSON.stringify({ data: { repository: { issues: { totalCount: issues }, pullRequests: { totalCount: pullRequests } } } }),
  stderr: "",
});
const failure: GhResult = { ok: false, stdout: "", stderr: "gh not found" };

function makeDeps(result: () => Promise<GhResult>) {
  const clock = { ms: 0 };
  const run = vi.fn<ForgeCountsDeps["run"]>(result);
  return { clock, run, deps: { run, now: () => clock.ms } };
}

describe("createForgeCountsReader", () => {
  // The page asks once per poll interval; an entry outliving that would answer a poll with the
  // previous poll's numbers, and the counts shown would be two intervals old.
  it("expires well before the page's poll comes round again", () => {
    expect(FORGE_COUNTS_TTL_MS * 2).toBeLessThanOrEqual(FORGE_COUNTS_POLL_MS);
  });

  it("answers from the forge, then from the cache until the TTL passes", async () => {
    const { clock, run, deps } = makeDeps(async () => answer(3, 1));
    const read = createForgeCountsReader(deps);
    expect(await read(repo("a"))).toEqual({ issues: 3, pullRequests: 1 });
    clock.ms = FORGE_COUNTS_TTL_MS - 1;
    await read(repo("a"));
    expect(run).toHaveBeenCalledTimes(1);
    clock.ms = FORGE_COUNTS_TTL_MS;
    await read(repo("a"));
    expect(run).toHaveBeenCalledTimes(2);
  });

  it("keys the cache by repository, so a second repository is asked about separately", async () => {
    const { run, deps } = makeDeps(async () => answer(0, 0));
    const read = createForgeCountsReader(deps);
    await read(repo("a"));
    await read(repo("b"));
    await read(repo("a"));
    expect(run).toHaveBeenCalledTimes(2);
  });

  it("shares one lookup between callers that ask while it is in flight", async () => {
    let release: (r: GhResult) => void = () => {};
    const { run, deps } = makeDeps(() => new Promise<GhResult>((resolve) => (release = resolve)));
    const read = createForgeCountsReader(deps);
    const first = read(repo("a"));
    const second = read(repo("a"));
    release(answer(5, 2));
    expect(await Promise.all([first, second])).toEqual([
      { issues: 5, pullRequests: 2 },
      { issues: 5, pullRequests: 2 },
    ]);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("caches a failure as null, so a missing CLI is not run again on every poll", async () => {
    const { run, deps } = makeDeps(async () => failure);
    const read = createForgeCountsReader(deps);
    expect(await read(repo("a"))).toBeNull();
    expect(await read(repo("a"))).toBeNull();
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("asks again after a lookup that threw, rather than holding the rejected one", async () => {
    let calls = 0;
    const { run, deps } = makeDeps(async () => {
      calls += 1;
      if (calls === 1) throw new Error("spawn blew up");
      return answer(1, 1);
    });
    const read = createForgeCountsReader(deps);
    await expect(read(repo("a"))).rejects.toThrow("spawn blew up");
    expect(await read(repo("a"))).toEqual({ issues: 1, pullRequests: 1 });
    expect(run).toHaveBeenCalledTimes(2);
  });

  it("never runs a CLI for a forge it cannot address", async () => {
    const { run, deps } = makeDeps(async () => answer(1, 1));
    const read = createForgeCountsReader(deps);
    expect(await read({ host: "git.example.org", kind: "unknown", path: "a/b", webUrl: null })).toBeNull();
    expect(run).not.toHaveBeenCalled();
  });
});

interface FakeRes {
  statusCode: number;
  payload: unknown;
  status(code: number): FakeRes;
  json(body: unknown): FakeRes;
}
const makeRes = (): FakeRes => ({
  statusCode: 200,
  payload: undefined,
  status(code) {
    this.statusCode = code;
    return this;
  },
  json(body) {
    this.payload = body;
    return this;
  },
});

type Handler = (req: { headers: { origin?: string }; body: unknown; method: string; path: string }, res: FakeRes) => Promise<void>;

function mount(options: Omit<Parameters<typeof mountForgeCountsRoute>[1], "isAllowedOrigin">, allowed = true): Handler {
  let handler: Handler | undefined;
  const app = { post: (_path: string, h: Handler) => (handler = h) } as unknown as Express;
  mountForgeCountsRoute(app, { isAllowedOrigin: () => allowed, ...options });
  if (!handler) throw new Error("route was not mounted");
  return handler;
}

describe("mountForgeCountsRoute (POST /api/forge-counts)", () => {
  const withDir = async (run: (dir: string) => Promise<void>) => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "forge-counts-"));
    try {
      await run(dir);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  };
  const post = (dir: unknown) => ({ headers: { origin: "http://localhost" }, body: { path: dir }, method: "POST", path: "/api/forge-counts" });

  it("answers the counts of the directory's repository", () =>
    withDir(async (dir) => {
      const handler = mount({ forgeOfDir: async () => repo("a"), readCounts: async () => ({ issues: 2, pullRequests: 4 }) });
      const res = makeRes();
      await handler(post(dir), res);
      expect(res.payload).toEqual({ counts: { issues: 2, pullRequests: 4 }, repo: "https://github.com/owner/a" });
    }));

  it("answers null for a directory with no remote, without asking the forge", () =>
    withDir(async (dir) => {
      const readCounts = vi.fn(async () => ({ issues: 1, pullRequests: 1 }));
      const handler = mount({ forgeOfDir: async () => null, readCounts });
      const res = makeRes();
      await handler(post(dir), res);
      expect(res.payload).toEqual({ counts: null, repo: null });
      expect(readCounts).not.toHaveBeenCalled();
    }));

  it("answers null rather than failing when the lookup throws", () =>
    withDir(async (dir) => {
      const handler = mount({
        forgeOfDir: async () => repo("a"),
        readCounts: async () => {
          throw new Error("boom");
        },
      });
      const res = makeRes();
      await handler(post(dir), res);
      expect(res.statusCode).toBe(200);
      expect(res.payload).toEqual({ counts: null, repo: null });
    }));

  it("refuses a relative path and a cross-origin caller before asking anything", async () => {
    const forgeOfDir = vi.fn(async () => repo("a"));
    const relative = makeRes();
    await mount({ forgeOfDir })(post("relative/dir"), relative);
    expect(relative.statusCode).toBe(400);
    const crossOrigin = makeRes();
    await mount({ forgeOfDir }, false)(post(os.tmpdir()), crossOrigin);
    expect(crossOrigin.statusCode).toBe(403);
    expect(forgeOfDir).not.toHaveBeenCalled();
  });
});
