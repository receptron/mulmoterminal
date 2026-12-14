// @vitest-environment node
import { describe, it, expect, vi } from "vitest";
import type { Express } from "express";
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { realpath } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  createNpmRegistryReader,
  fetchManifest,
  mountNpmPackageRoute,
  NPM_ANSWER_TTL_MS,
  NPM_FAILURE_TTL_MS,
  NPM_REGISTRY_TIMEOUT_MS,
  npmPackageOfDir,
  readPackageJson,
  type NpmPackageDeps,
  type NpmRegistryDeps,
  type NpmRegistryReader,
  type PackageJsonRead,
  type RegistryAnswer,
  type RegistryManifest,
} from "../../../server/npm/npm-package.js";
import type { RemoteForge } from "../../../server/git/forge-host.js";
import type { Fetch } from "../../../server/backends/dataSources/fetchBounded.js";
import { execFileSync } from "node:child_process";

const REPO = "https://github.com/o/r";
const REPO_ID = "github.com/o/r";
const manifest = (repository: unknown = REPO): RegistryManifest => ({ status: 200, body: { name: "p", repository } });

function makeReader(answer: () => Promise<RegistryManifest>) {
  const clock = { ms: 0 };
  const fetchManifest = vi.fn<NpmRegistryDeps["fetchManifest"]>(answer);
  return { clock, fetchManifest, read: createNpmRegistryReader({ fetchManifest, now: () => clock.ms }) };
}

describe("createNpmRegistryReader", () => {
  it("keeps an answer for an hour and a failure for five minutes", () => {
    expect(NPM_ANSWER_TTL_MS).toBe(60 * 60_000);
    expect(NPM_FAILURE_TTL_MS).toBe(5 * 60_000);
  });

  it("reuses a published answer for a later request, and asks separately for another name", async () => {
    const { read, fetchManifest: fetchSpy } = makeReader(async () => manifest());
    await read("p");
    await read("p");
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    await read("q");
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(fetchSpy).toHaveBeenLastCalledWith("https://registry.npmjs.org/q/latest");
  });

  it("reads 200 as published with its repository, asking for the escaped name's latest version", async () => {
    const { read, fetchManifest } = makeReader(async () => manifest());
    expect(await read("@s/p")).toEqual({ published: true, repositoryId: REPO_ID });
    expect(fetchManifest).toHaveBeenCalledWith("https://registry.npmjs.org/@s%2fp/latest");
  });

  it("reads 404 as not published", async () => {
    const { read } = makeReader(async () => ({ status: 404, body: null }));
    expect(await read("p")).toEqual({ published: false });
  });

  it("reads a published version with no repository as published but unclaimable", async () => {
    const { read } = makeReader(async () => ({ status: 200, body: { name: "p" } }));
    expect(await read("p")).toEqual({ published: true, repositoryId: null });
  });

  it.each([500, 503, 429, 301])("answers null for status %d", async (status) => {
    const { read } = makeReader(async () => ({ status, body: null }));
    expect(await read("p")).toBeNull();
  });

  it.each([
    ["the request throws", async (): Promise<RegistryManifest> => Promise.reject(new Error("offline"))],
    ["a 200 body is not an object", async (): Promise<RegistryManifest> => ({ status: 200, body: "nope" })],
  ])("answers null when %s", async (_label, answer) => {
    const { read } = makeReader(answer);
    expect(await read("p")).toBeNull();
  });

  it("keeps an answer, published or not, for the answer TTL", async () => {
    const { read, fetchManifest, clock } = makeReader(async () => ({ status: 404, body: null }));
    await read("p");
    clock.ms = NPM_ANSWER_TTL_MS - 1;
    expect(await read("p")).toEqual({ published: false });
    expect(fetchManifest).toHaveBeenCalledTimes(1);
    clock.ms = NPM_ANSWER_TTL_MS;
    await read("p");
    expect(fetchManifest).toHaveBeenCalledTimes(2);
  });

  it("asks again after a failure sooner than after an answer", async () => {
    expect(NPM_FAILURE_TTL_MS).toBeLessThan(NPM_ANSWER_TTL_MS);
    const { read, fetchManifest, clock } = makeReader(async () => ({ status: 503, body: null }));
    await read("p");
    clock.ms = NPM_FAILURE_TTL_MS - 1;
    await read("p");
    expect(fetchManifest).toHaveBeenCalledTimes(1);
    fetchManifest.mockResolvedValue(manifest());
    clock.ms = NPM_FAILURE_TTL_MS;
    expect(await read("p")).toEqual({ published: true, repositoryId: REPO_ID });
    expect(fetchManifest).toHaveBeenCalledTimes(2);
  });

  it("shares one lookup among requests for the same name in flight", async () => {
    let answer: (m: RegistryManifest) => void = () => {};
    const { read, fetchManifest } = makeReader(() => new Promise<RegistryManifest>((resolve) => (answer = resolve)));
    const both = Promise.all([read("p"), read("p")]);
    answer(manifest());
    expect(await both).toEqual([
      { published: true, repositoryId: REPO_ID },
      { published: true, repositoryId: REPO_ID },
    ]);
    expect(fetchManifest).toHaveBeenCalledTimes(1);
  });
});

const GITHUB_REMOTE = (repo: string): RemoteForge => ({ host: "github.com", kind: "github", path: repo, webUrl: `https://github.com/${repo}` });

interface DepsOptions {
  registry?: RegistryAnswer | null;
  remote?: RemoteForge | null;
}

// A file's value is its parsed content; UNUSABLE stands for one that is there but cannot be read.
const UNUSABLE = Symbol("unusable");

function makeDeps(
  files: Record<string, unknown>,
  root: string,
  { registry = { published: true, repositoryId: REPO_ID }, remote = GITHUB_REMOTE("o/r") }: DepsOptions = {},
) {
  const readOf = (dir: string): PackageJsonRead => {
    if (!Object.hasOwn(files, dir)) return { kind: "absent" };
    const value = files[dir];
    return { kind: "present", pkg: value === UNUSABLE ? null : value };
  };
  return {
    readPackageJson: vi.fn(async (dir: string) => readOf(dir)),
    isRepoRoot: (dir: string) => dir === root,
    readRegistry: vi.fn<NpmRegistryReader>(async () => registry),
    remoteForgeOf: vi.fn(async () => remote),
  };
}

describe("npmPackageOfDir", () => {
  const root = path.resolve("/work/repo");
  const sub = path.join(root, "packages", "a");

  it("links the published package of the directory when its repository is this checkout's remote", async () => {
    const deps = makeDeps({ [root]: { name: "@s/p" } }, root);
    expect(await npmPackageOfDir(root, deps)).toEqual({ name: "@s/p", url: "https://www.npmjs.com/package/@s/p" });
    expect(deps.readRegistry.mock.calls).toEqual([["@s/p"]]);
  });

  it("finds the package.json above a sub-directory, up to the repository root", async () => {
    const deps = makeDeps({ [root]: { name: "p" } }, root);
    expect(await npmPackageOfDir(path.join(root, "src", "lib"), deps)).toMatchObject({ name: "p" });
  });

  it("uses the nearest package.json, not the root's", async () => {
    const deps = makeDeps({ [root]: { name: "root-pkg" }, [sub]: { name: "sub-pkg" } }, root);
    expect(await npmPackageOfDir(sub, deps)).toMatchObject({ name: "sub-pkg" });
    expect(deps.readRegistry.mock.calls).toEqual([["sub-pkg"]]);
  });

  it("does not fall through a private package to its parent's", async () => {
    const deps = makeDeps({ [root]: { name: "root-pkg" }, [sub]: { name: "sub-pkg", private: true } }, root);
    expect(await npmPackageOfDir(sub, deps)).toBeNull();
    expect(deps.readRegistry).not.toHaveBeenCalled();
  });

  it.each([
    ["unreadable or oversized", UNUSABLE],
    ["valid JSON that is not an object", null],
  ])("stops at a child package.json that is %s, without asking the registry", async (_label, child) => {
    const deps = makeDeps({ [root]: { name: "root-pkg" }, [sub]: child }, root);
    expect(await npmPackageOfDir(sub, deps)).toBeNull();
    expect(deps.readRegistry).not.toHaveBeenCalled();
  });

  it("never asks the registry when the checkout names no repository", async () => {
    const deps = makeDeps({ [root]: { name: "aaa" } }, root, { remote: null });
    expect(await npmPackageOfDir(root, deps)).toBeNull();
    expect(deps.readRegistry).not.toHaveBeenCalled();
  });

  it.each([
    ["a private registry", { registry: "https://npm.internal.example/" }],
    ["restricted access", { access: "restricted" }],
    ["an unparsable registry", { registry: "not a url" }],
    ["a registry that is not a string", { registry: 1 }],
    ["its scope's private registry", { "@internal:registry": "https://npm.internal.example/" }],
    ["a configured scope mapped to a private registry", { scope: "internal", "@internal:registry": "https://npm.internal.example/" }],
    ["any scope mapped to a private registry", { "@other:registry": "https://npm.internal.example/" }],
  ])("never sends a name published to %s to the public registry, scoped or not", async (_label, publishConfig) => {
    const deps = makeDeps({ [root]: { name: "@internal/demo", publishConfig } }, root);
    expect(await npmPackageOfDir(root, deps)).toBeNull();
    const unscoped = makeDeps({ [root]: { name: "demo", publishConfig } }, root);
    expect(await npmPackageOfDir(root, unscoped)).toBeNull();
    expect(deps.readRegistry).not.toHaveBeenCalled();
    expect(unscoped.readRegistry).not.toHaveBeenCalled();
  });

  it("still asks when every registry setting names the public registry", async () => {
    const deps = makeDeps({ [root]: { name: "@s/p", publishConfig: { "@s:registry": "https://registry.npmjs.org", tag: "next" } } }, root);
    expect(await npmPackageOfDir(root, deps)).toMatchObject({ name: "@s/p" });
  });

  it("still asks for a package that names the public registry explicitly", async () => {
    const deps = makeDeps({ [root]: { name: "p", publishConfig: { registry: "https://registry.npmjs.org/", access: "public" } } }, root);
    expect(await npmPackageOfDir(root, deps)).toMatchObject({ name: "p" });
  });

  it("never reads above the repository root", async () => {
    const deps = makeDeps({ [path.dirname(root)]: { name: "outside" } }, root);
    expect(await npmPackageOfDir(sub, deps)).toBeNull();
  });

  it("does not link a same-named package from another repository", async () => {
    const deps = makeDeps({ [root]: { name: "aaa" } }, root, { registry: { published: true, repositoryId: "github.com/stranger/aaa" } });
    expect(await npmPackageOfDir(root, deps)).toBeNull();
  });

  it("links a fork through the repository its package.json still names", async () => {
    const deps = makeDeps({ [root]: { name: "p", repository: "github:o/r" } }, root, { remote: GITHUB_REMOTE("me/r-fork") });
    expect(await npmPackageOfDir(root, deps)).toMatchObject({ name: "p" });
  });

  it.each([
    ["not published", { published: false }],
    ["published with no repository", { published: true, repositoryId: null }],
    ["unknown to the registry", null],
  ] satisfies [string, RegistryAnswer | null][])("answers null for a package %s", async (_label, registry) => {
    const deps = makeDeps({ [root]: { name: "p" } }, root, { registry });
    expect(await npmPackageOfDir(root, deps)).toBeNull();
  });
});

describe("readPackageJson", () => {
  const withDir = async (run: (dir: string) => Promise<void>) => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "npm-package-"));
    try {
      await run(dir);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  };
  const unusable: PackageJsonRead = { kind: "present", pkg: null };

  it("parses the file", () =>
    withDir(async (dir) => {
      writeFileSync(path.join(dir, "package.json"), '{"name":"p"}');
      expect(await readPackageJson(dir)).toEqual({ kind: "present", pkg: { name: "p" } });
    }));

  it("reports a missing file as absent", () =>
    withDir(async (dir) => {
      expect(await readPackageJson(dir)).toEqual({ kind: "absent" });
    }));

  it("reports broken JSON, a directory, and an oversized file as present but unusable", () =>
    withDir(async (dir) => {
      writeFileSync(path.join(dir, "package.json"), "{");
      expect(await readPackageJson(dir)).toEqual(unusable);
      const nested = path.join(dir, "nested");
      mkdirSync(path.join(nested, "package.json"), { recursive: true });
      expect(await readPackageJson(nested)).toEqual(unusable);
      writeFileSync(path.join(dir, "package.json"), JSON.stringify({ name: "p", pad: "x".repeat(1024 * 1024) }));
      expect(await readPackageJson(dir)).toEqual(unusable);
    }));

  // Node has no mkfifo, so the binary is named by absolute path rather than found on PATH.
  const mkfifo = ["/usr/bin/mkfifo", "/bin/mkfifo"].find((candidate) => existsSync(candidate));

  it.skipIf(!mkfifo)("refuses a FIFO named package.json at once, with no writer", () =>
    withDir(async (dir) => {
      execFileSync(mkfifo ?? "", [path.join(dir, "package.json")]);
      expect(await readPackageJson(dir)).toEqual(unusable);
    }),
  );

  it.skipIf(process.platform === "win32")("refuses a package.json that is a symbolic link", () =>
    withDir(async (dir) => {
      const outside = path.join(dir, "outside.json");
      writeFileSync(outside, '{"name":"outside"}');
      const inner = path.join(dir, "inner");
      mkdirSync(inner);
      symlinkSync(outside, path.join(inner, "package.json"));
      expect(await readPackageJson(inner)).toEqual(unusable);
    }),
  );
});

describe("fetchManifest", () => {
  const response = (status: number, body: string) => new Response(body, { status });

  it("parses a 200", async () => {
    expect(await fetchManifest("https://registry.npmjs.org/p/latest", async () => response(200, '{"name":"p"}'))).toEqual({ status: 200, body: { name: "p" } });
  });

  it("answers a 404 without reading its body as JSON", async () => {
    expect(await fetchManifest("https://registry.npmjs.org/p/latest", async () => response(404, "not json"))).toEqual({ status: 404, body: null });
  });

  it("throws, naming the URL, for a body that is not JSON or is too large", async () => {
    await expect(fetchManifest("https://registry.npmjs.org/p/latest", async () => response(200, "<html>"))).rejects.toThrow("registry.npmjs.org/p/latest");
    await expect(fetchManifest("https://registry.npmjs.org/p/latest", async () => response(200, "x".repeat(3 * 1024 * 1024)))).rejects.toThrow("too large");
  });

  it("asks the default fetch not to follow redirects", async () => {
    const fetchSpy = vi.fn<typeof fetch>(async () => new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", fetchSpy);
    try {
      await fetchManifest("https://registry.npmjs.org/p/latest");
      expect(fetchSpy.mock.calls[0]?.[1]?.redirect).toBe("error");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("waits ten seconds for the registry", () => {
    expect(NPM_REGISTRY_TIMEOUT_MS).toBe(10_000);
  });

  it("gives up on a registry that does not answer within the timeout", async () => {
    vi.useFakeTimers();
    const hang: Fetch = (_url, init) => new Promise<Response>((_resolve, reject) => init.signal.addEventListener("abort", () => reject(new Error("aborted"))));
    try {
      const pending = fetchManifest("https://registry.npmjs.org/p/latest", hang);
      const settled = vi.fn();
      pending.then(settled, settled);
      await vi.advanceTimersByTimeAsync(NPM_REGISTRY_TIMEOUT_MS - 1);
      expect(settled).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);
      await expect(pending).rejects.toThrow("no answer within");
    } finally {
      vi.useRealTimers();
    }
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

function mount(deps: NpmPackageDeps, allowed = true): Handler {
  let handler: Handler | undefined;
  const app = { post: (_path: string, h: Handler) => (handler = h) } as unknown as Express;
  mountNpmPackageRoute(app, { isAllowedOrigin: () => allowed, deps });
  if (!handler) throw new Error("route was not mounted");
  return handler;
}

describe("mountNpmPackageRoute (POST /api/npm-package)", () => {
  const post = (dir: unknown) => ({ headers: { origin: "http://localhost" }, body: { path: dir }, method: "POST", path: "/api/npm-package" });

  it("answers the directory's package", async () => {
    // The route's own realpath: on Windows realpathSync keeps an 8.3 short name that this one expands.
    const dir = await realpath(os.tmpdir());
    const res = makeRes();
    await mount(makeDeps({ [dir]: { name: "p" } }, dir))(post(dir), res);
    expect(res.payload).toEqual({ npm: { name: "p", url: "https://www.npmjs.com/package/p" } });
  });

  it.skipIf(process.platform === "win32")("searches a symlinked cwd inside the checkout it points into", async () => {
    const base = realpathSync(mkdtempSync(path.join(os.tmpdir(), "npm-link-")));
    try {
      const outer = path.join(base, "outer");
      const inner = path.join(base, "inner");
      mkdirSync(path.join(inner, ".git"), { recursive: true });
      mkdirSync(path.join(inner, "src"));
      mkdirSync(outer);
      writeFileSync(path.join(outer, "package.json"), '{"name":"outer"}');
      symlinkSync(path.join(inner, "src"), path.join(outer, "link"));
      const deps = { ...makeDeps({}, ""), isRepoRoot: (dir: string) => dir === inner };
      await mount(deps)(post(path.join(outer, "link")), makeRes());
      expect(deps.readPackageJson.mock.calls.map(([dir]) => dir)).toEqual([path.join(inner, "src"), inner]);
    } finally {
      rmSync(base, { recursive: true, force: true });
    }
  });

  it("answers null rather than failing when the lookup throws", async () => {
    const deps: NpmPackageDeps = {
      ...makeDeps({}, "/"),
      readPackageJson: async () => {
        throw new Error("boom");
      },
    };
    const res = makeRes();
    await mount(deps)(post(os.tmpdir()), res);
    expect(res.statusCode).toBe(200);
    expect(res.payload).toEqual({ npm: null });
  });

  it("refuses a relative path and a cross-origin caller before reading anything", async () => {
    const deps = makeDeps({}, "/");
    const readSpy = deps.readPackageJson;
    const relative = makeRes();
    await mount(deps)(post("relative/dir"), relative);
    expect(relative.statusCode).toBe(400);
    const crossOrigin = makeRes();
    await mount(deps, false)(post(os.tmpdir()), crossOrigin);
    expect(crossOrigin.statusCode).toBe(403);
    expect(readSpy).not.toHaveBeenCalled();
  });
});
