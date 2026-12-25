// @vitest-environment node
//
// POST /api/create-dir against a real directory tree and a real git (#4354).
import { describe, it, expect, beforeAll, vi } from "vitest";
import fs from "node:fs/promises";
import express from "express";
import { existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { appRequest } from "../../helpers/appRequest.js";
import { makeTempDir } from "../../support/tempDir";
import { envWithoutGitPlace, mountCreateDirRoute } from "../../../server/files/create-dir-route.js";
import { CREATE_DIR_ROUTE } from "../../../common/missingDir.js";

let home: string;
let request: ReturnType<typeof appRequest>;

beforeAll(() => {
  home = makeTempDir("mt-create-dir-");
  const app = express();
  app.use(express.json());
  mountCreateDirRoute(app, home);
  request = appRequest(app);
});

const post = async (body: unknown) => {
  const response = await request(CREATE_DIR_ROUTE, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const answer: unknown = await response.json();
  return { status: response.status, answer };
};

it("drops where git was told its repository is, however the name is cased, and nothing else", () => {
  const kept = { PATH: "/bin", GIT_AUTHOR_NAME: "a", GIT_DIRECTORY: "b" };
  const place = { GIT_DIR: "1", Git_Work_Tree: "2", git_common_dir: "3", GIT_OBJECT_DIRECTORY: "4", Git_Index_File: "5" };
  expect(envWithoutGitPlace({ ...kept, ...place })).toEqual(kept);
});

describe("POST /api/create-dir", () => {
  it("makes the folder and its missing parents, and no repository unless asked", async () => {
    const dir = path.join(home, "a", "b", "c");
    expect(await post({ path: dir, gitInit: false })).toEqual({ status: 200, answer: { cwd: dir } });
    expect(readdirSync(dir)).toEqual([]);
  });

  it("makes a repository of the folder when asked", async () => {
    const dir = path.join(home, "repo");
    expect((await post({ path: dir, gitInit: true })).status).toBe(200);
    expect(existsSync(path.join(dir, ".git", "HEAD"))).toBe(true);
  });

  it("reads a leading ~ as the home folder, and drops a trailing separator", async () => {
    expect(await post({ path: "~/tilde/", gitInit: false })).toEqual({ status: 200, answer: { cwd: path.join(home, "tilde") } });
    expect(existsSync(path.join(home, "tilde"))).toBe(true);
  });

  it("leaves a folder that is already there as it is, with no repository made in it", async () => {
    const dir = path.join(home, "there");
    mkdirSync(dir);
    writeFileSync(path.join(dir, "kept.txt"), "kept");
    expect((await post({ path: dir, gitInit: true })).status).toBe(200);
    expect(readdirSync(dir)).toEqual(["kept.txt"]);
  });

  it.each(["relative/dir", ""])("refuses %j, which names no folder on this machine", async (typed) => {
    expect(await post({ path: typed, gitInit: false })).toMatchObject({ status: 400, answer: { reason: "not-absolute" } });
  });

  it("makes the repository in the folder even when the server was told of another one", async () => {
    const dir = path.join(home, "hooked");
    const elsewhere = path.join(home, "elsewhere");
    process.env.GIT_DIR = elsewhere;
    try {
      expect((await post({ path: dir, gitInit: true })).status).toBe(200);
    } finally {
      delete process.env.GIT_DIR;
    }
    expect(existsSync(path.join(dir, ".git", "HEAD"))).toBe(true);
    expect(existsSync(elsewhere)).toBe(false);
  });

  // Windows refuses a mkdir of a drive's root, so a folder right under one must not ask for it.
  it("does not ask for the parent of a folder whose parent is there", async () => {
    const mkdir = vi.spyOn(fs, "mkdir");
    const dir = path.join(home, "alone");
    await post({ path: dir, gitInit: false });
    expect(mkdir.mock.calls.map(([made]) => made)).toEqual([dir]);
    mkdir.mockRestore();
  });

  it("refuses a request with no path", async () => {
    expect((await post({ gitInit: true })).status).toBe(400);
  });

  it("says why a folder could not be made", async () => {
    const file = path.join(home, "file.txt");
    writeFileSync(file, "");
    expect(await post({ path: file, gitInit: false })).toMatchObject({ status: 500, answer: { reason: "mkdir" } });
    expect(await post({ path: path.join(file, "below"), gitInit: false })).toMatchObject({ status: 500, answer: { reason: "mkdir" } });
  });

  it("keeps the folder and says so when only git init failed", async () => {
    const dir = path.join(home, "no-git");
    const searchPath = process.env.PATH;
    process.env.PATH = path.join(home, "nothing-here");
    try {
      expect(await post({ path: dir, gitInit: true })).toMatchObject({
        status: 500,
        answer: { reason: "git-init", detail: expect.stringContaining("installed") },
      });
    } finally {
      process.env.PATH = searchPath;
    }
    expect(readdirSync(dir)).toEqual([]);
  });
});
