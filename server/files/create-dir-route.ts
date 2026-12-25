// POST /api/create-dir makes the folder the launch form was pointed at, and turns it into a git
// repository when that was asked for (#4354). Behind the central same-origin gate, as every POST is.
import type { Express } from "express";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { runToolOffLoop } from "../git/run-tool-off-loop.js";
import type { ToolRun } from "../git/run-tool.js";
import { canonicalDir } from "../infra/fs/path-within.js";
import { requestBody } from "../routes/requestBody.js";
import { hasErrnoCode, messageOf } from "../errors.js";
import { expandTilde } from "./pathContainment.js";
import { CREATE_DIR_ROUTE, type CreateDirFailure, type CreateDirRefusal } from "../../common/missingDir.js";

const GIT_INIT_TIMEOUT_MS = 30_000;

type CreateDirResult = { ok: true; cwd: string } | ({ ok: false } & CreateDirRefusal);

const refused = (reason: CreateDirFailure, detail: string): CreateDirResult => ({ ok: false, reason, detail });

const gitInitProblem = (run: ToolRun): string | null => {
  if (run.end === "exit" && run.code === 0) return null;
  if (run.end === "spawn-error") return "git could not be started; is it installed and on the server's PATH?";
  return run.stderr.trim() || run.end;
};

// Where a server started from a git hook was told its repository is. Kept, `git init` would make the
// repository there instead of in the new folder.
const GIT_PLACE_VARIABLES = new Set(["GIT_DIR", "GIT_WORK_TREE", "GIT_COMMON_DIR", "GIT_OBJECT_DIRECTORY", "GIT_INDEX_FILE"]);
// In any case, as Windows reads the names in any.
export const envWithoutGitPlace = (env: NodeJS.ProcessEnv): NodeJS.ProcessEnv =>
  Object.fromEntries(Object.entries(env).filter(([name]) => !GIT_PLACE_VARIABLES.has(name.toUpperCase())));

async function makeLeaf(dir: string): Promise<boolean> {
  try {
    await fs.mkdir(dir);
    return true;
  } catch (err) {
    if (!hasErrnoCode(err) || err.code !== "EEXIST") throw err;
    // Passes for a folder and throws for a file.
    await fs.mkdir(dir, { recursive: true });
    return false;
  }
}

/** Whether this call made the folder itself, and not only its parents: somebody else may have since the form looked.
 *  The parents only when one is missing: Windows refuses even a recursive mkdir of a drive's root. */
async function makeFolder(dir: string): Promise<boolean> {
  try {
    return await makeLeaf(dir);
  } catch (err) {
    if (!hasErrnoCode(err) || err.code !== "ENOENT") throw err;
  }
  await fs.mkdir(path.dirname(dir), { recursive: true });
  return makeLeaf(dir);
}

// A folder that was already there is opened as it is and never turned into a repository.
export async function createDir(typed: string, gitInit: boolean, homeDir: string): Promise<CreateDirResult> {
  const expanded = expandTilde(typed.trim(), homeDir);
  if (!path.isAbsolute(expanded)) return refused("not-absolute", typed);
  const cwd = canonicalDir(expanded);
  try {
    const made = await makeFolder(cwd);
    if (!made || !gitInit) return { ok: true, cwd };
  } catch (err) {
    return refused("mkdir", messageOf(err));
  }
  const problem = gitInitProblem(await runToolOffLoop("git", ["init"], { cwd, env: envWithoutGitPlace(process.env), timeoutMs: GIT_INIT_TIMEOUT_MS }));
  return problem === null ? { ok: true, cwd } : refused("git-init", problem);
}

export function mountCreateDirRoute(app: Express, homeDir: string = os.homedir()): void {
  app.post(CREATE_DIR_ROUTE, async (req, res) => {
    const { path: typed, gitInit } = requestBody(req.body);
    if (typeof typed !== "string") return res.status(400).json({ error: "path must be a string" });
    const result = await createDir(typed, gitInit === true, homeDir);
    if (result.ok) return res.json({ cwd: result.cwd });
    const refusal: CreateDirRefusal = { reason: result.reason, detail: result.detail };
    res.status(result.reason === "not-absolute" ? 400 : 500).json(refusal);
  });
}
