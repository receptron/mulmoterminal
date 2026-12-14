// POST /api/npm-package { path } -> { npm: { name, url } | null } — the npm package a cell's directory
// belongs to, linked beside its path. Shown only when the registry has the name AND its latest
// version names the same repository as this checkout: a name alone would link a scratch folder
// called `aaa` to a stranger's package, and a name never published to a 404 page.
import type { Express, Request } from "express";
import { constants, existsSync } from "node:fs";
import { open, realpath, type FileHandle } from "node:fs/promises";
import path from "node:path";
import { isRecord } from "../../common/isRecord.js";
import type { NpmPackage } from "../../common/npmPackage.js";
import { fetchBounded, jsonBody, type Fetch } from "../backends/dataSources/fetchBounded.js";
import { resolveDirRequest } from "../files/dirRequest.js";
import { NO_FOLLOW } from "../files/verifiedWrite.js";
import type { RemoteForge } from "../git/forge-host.js";
import { resolveRemoteForge } from "../git/gitRemote.js";
import { createTtlCache } from "../git/ttl-cache.js";
import { npmPageUrlOf, packageJsonDirs, publishableNameOf, registryUrlOf } from "./npm-package-name.js";
import { repositoryIdOf, repositoryIdOfForge } from "./npm-repository.js";

export const NPM_ANSWER_TTL_MS = 60 * 60_000;
// A failure is not an answer, so it is asked again soon.
export const NPM_FAILURE_TTL_MS = 5 * 60_000;
export const NPM_REGISTRY_TIMEOUT_MS = 10_000;
const NPM_MANIFEST_MAX_BYTES = 2 * 1024 * 1024;
const PACKAGE_JSON_MAX_BYTES = 1024 * 1024;
const HTTP_OK = 200;
const HTTP_NOT_FOUND = 404;

/** What the registry says of a name: not there, or there with the repository its latest version names. */
export type RegistryAnswer = { published: false } | { published: true; repositoryId: string | null };

export interface RegistryManifest {
  status: number;
  body: unknown;
}

export interface NpmRegistryDeps {
  /** Throws when the registry could not be asked or its answer could not be read. */
  fetchManifest: (url: string) => Promise<RegistryManifest>;
  now: () => number;
}

// A redirect is refused rather than followed: the answer must come from the registry that was asked.
const fetchNoRedirect: Fetch = (url, init) => fetch(url, { ...init, redirect: "error" });

export async function fetchManifest(url: string, fetchImpl: Fetch = fetchNoRedirect): Promise<RegistryManifest> {
  const fetched = await fetchBounded(url, fetchImpl, { label: "the npm registry", timeoutMs: NPM_REGISTRY_TIMEOUT_MS, maxBytes: NPM_MANIFEST_MAX_BYTES });
  if (!fetched.ok) throw new Error(`${fetched.error} (${url})`);
  if (fetched.value.status !== HTTP_OK) return { status: fetched.value.status, body: null };
  const parsed = jsonBody(fetched.value, "the npm registry");
  if (!parsed.ok) throw new Error(`${parsed.error} (${url})`);
  return { status: HTTP_OK, body: parsed.value };
}

const defaultRegistryDeps: NpmRegistryDeps = { fetchManifest: (url) => fetchManifest(url), now: Date.now };

function answerOf({ status, body }: RegistryManifest): RegistryAnswer | null {
  if (status === HTTP_NOT_FOUND) return { published: false };
  if (status !== HTTP_OK || !isRecord(body)) return null;
  return { published: true, repositoryId: repositoryIdOf(body.repository) };
}

async function askRegistry(deps: NpmRegistryDeps, name: string): Promise<RegistryAnswer | null> {
  try {
    return answerOf(await deps.fetchManifest(registryUrlOf(name)));
  } catch {
    return null;
  }
}

export type NpmRegistryReader = (name: string) => Promise<RegistryAnswer | null>;

// Answers and failures are cached apart because they live for different lengths of time.
export function createNpmRegistryReader(deps: NpmRegistryDeps = defaultRegistryDeps): NpmRegistryReader {
  const answers = createTtlCache<RegistryAnswer>();
  const failures = createTtlCache<true>();
  const inFlight = new Map<string, Promise<RegistryAnswer | null>>();

  async function lookup(name: string): Promise<RegistryAnswer | null> {
    try {
      const answer = await askRegistry(deps, name);
      if (answer === null) failures.set(name, true, deps.now);
      else answers.set(name, answer, deps.now);
      return answer;
    } finally {
      inFlight.delete(name);
    }
  }

  return async (name) => {
    const answer = answers.get(name, deps.now, NPM_ANSWER_TTL_MS);
    if (answer !== undefined) return answer;
    if (failures.get(name, deps.now, NPM_FAILURE_TTL_MS)) return null;
    const pending = inFlight.get(name) ?? lookup(name);
    inFlight.set(name, pending);
    return pending;
  };
}

/** A package.json that is not there lets the search go on to the parent; one that is there but
 *  cannot be used (unreadable, too large, not JSON, a symbolic link) stops it with no link. */
export type PackageJsonRead = { kind: "absent" } | { kind: "present"; pkg: unknown };

const ABSENT: PackageJsonRead = { kind: "absent" };
const UNUSABLE: PackageJsonRead = { kind: "present", pkg: null };
// Neither flag exists on Windows, where a symlinked package.json is not refused. Nonblocking so a FIFO
// named package.json is opened and then refused as not a file, instead of holding a worker for a writer.
const OPEN_FLAGS = constants.O_RDONLY | NO_FOLLOW | (constants.O_NONBLOCK ?? 0);

const isMissing = (e: unknown): boolean => isRecord(e) && (e.code === "ENOENT" || e.code === "ENOTDIR");

// One handle for the type check and the read, so the file cannot be swapped between them, and a read
// capped one byte past the limit so growth past it is seen rather than truncated into valid JSON.
async function readCapped(handle: FileHandle, maxBytes: number): Promise<Buffer | null> {
  const buffer = Buffer.alloc(maxBytes + 1);
  const readFrom = async (offset: number): Promise<number> => {
    const { bytesRead } = await handle.read(buffer, offset, buffer.length - offset, offset);
    return bytesRead === 0 || offset + bytesRead >= buffer.length ? offset + bytesRead : readFrom(offset + bytesRead);
  };
  const total = await readFrom(0);
  return total > maxBytes ? null : buffer.subarray(0, total);
}

async function parseHandle(handle: FileHandle): Promise<PackageJsonRead> {
  if (!(await handle.stat()).isFile()) return UNUSABLE;
  const bytes = await readCapped(handle, PACKAGE_JSON_MAX_BYTES);
  return bytes ? { kind: "present", pkg: JSON.parse(bytes.toString("utf8")) } : UNUSABLE;
}

async function openNoFollow(file: string): Promise<FileHandle | PackageJsonRead> {
  try {
    return await open(file, OPEN_FLAGS);
  } catch (e) {
    return isMissing(e) ? ABSENT : UNUSABLE;
  }
}

export async function readPackageJson(dir: string): Promise<PackageJsonRead> {
  const handle = await openNoFollow(path.join(dir, "package.json"));
  if ("kind" in handle) return handle;
  try {
    return await parseHandle(handle);
  } catch {
    return UNUSABLE;
  } finally {
    await handle.close();
  }
}

const isRepoRoot = (dir: string): boolean => existsSync(path.join(dir, ".git"));

export interface NpmPackageDeps {
  readPackageJson: (dir: string) => Promise<PackageJsonRead>;
  isRepoRoot: (dir: string) => boolean;
  readRegistry: NpmRegistryReader;
  remoteForgeOf: (dir: string) => Promise<RemoteForge | null>;
}

async function nearestPackageJson(dirs: string[], read: NpmPackageDeps["readPackageJson"]): Promise<unknown> {
  const [first, ...rest] = dirs;
  if (first === undefined) return null;
  const found = await read(first);
  return found.kind === "present" ? found.pkg : nearestPackageJson(rest, read);
}

// The repositories this checkout can claim: its git remote, and the one its package.json names
// (which is what a fork still says, while its remote is the fork).
async function localRepositoryIds(dir: string, pkg: unknown, deps: NpmPackageDeps): Promise<string[]> {
  const forge = await deps.remoteForgeOf(dir);
  const ids = [forge ? repositoryIdOfForge(forge) : null, isRecord(pkg) ? repositoryIdOf(pkg.repository) : null];
  return ids.filter((id): id is string => id !== null);
}

/** The nearest package.json decides: a private or unusable one hides the link rather than falling
 *  through to a parent's, which would name a different package. The registry is asked only when this
 *  checkout names a repository its answer could match, so a folder with none sends nothing out. */
export async function npmPackageOfDir(dir: string, deps: NpmPackageDeps): Promise<NpmPackage | null> {
  const pkg = await nearestPackageJson(packageJsonDirs(dir, deps.isRepoRoot), deps.readPackageJson);
  const name = publishableNameOf(pkg);
  if (!name) return null;
  const local = await localRepositoryIds(dir, pkg, deps);
  if (local.length === 0) return null;
  const answer = await deps.readRegistry(name);
  if (!answer?.published || !answer.repositoryId) return null;
  return local.includes(answer.repositoryId) ? { name, url: npmPageUrlOf(name) } : null;
}

interface NpmPackageRouteOptions {
  isAllowedOrigin: (origin: string | undefined, remoteAddress: string | undefined) => boolean;
  deps?: NpmPackageDeps;
}

const defaultDeps = (): NpmPackageDeps => ({ readPackageJson, isRepoRoot, readRegistry: createNpmRegistryReader(), remoteForgeOf: resolveRemoteForge });

export function mountNpmPackageRoute(app: Express, { isAllowedOrigin, deps = defaultDeps() }: NpmPackageRouteOptions) {
  app.post("/api/npm-package", async (req: Request, res) => {
    const dir = resolveDirRequest(req, res, isAllowedOrigin);
    if (!dir) return;
    try {
      // The physical directory, so a symlinked cwd is searched inside the checkout it really is.
      res.json({ npm: await npmPackageOfDir(await realpath(dir), deps) });
    } catch {
      res.json({ npm: null });
    }
  });
}
