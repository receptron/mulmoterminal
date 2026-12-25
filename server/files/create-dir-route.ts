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
import { messageOf } from "../errors.js";
import { expandTilde } from "./pathContainment.js";
import { CREATE_DIR_ROUTE, type CreateDirFailure, type CreateDirRefusal } from "../../common/missingDir.js";

const GIT_INIT_TIMEOUT_MS = 30_000;

type CreateDirResult = { ok: true; cwd: string } | ({ ok: false } & CreateDirRefusal);

const refused = (reason: CreateDirFailure, detail: string): CreateDirResult => ({ ok: false, reason, detail });

const gitInitProblem = (run: ToolRun): string | null => (run.end === "exit" && run.code === 0 ? null : run.stderr.trim() || run.end);

// `mkdir` answers undefined for a folder that was already there: somebody made it since the form
// looked, so it is opened as it is and never turned into a repository.
export async function createDir(typed: string, gitInit: boolean, homeDir: string): Promise<CreateDirResult> {
  const expanded = expandTilde(typed.trim(), homeDir);
  if (!path.isAbsolute(expanded)) return refused("not-absolute", typed);
  const cwd = canonicalDir(expanded);
  try {
    const made = await fs.mkdir(cwd, { recursive: true });
    if (made === undefined || !gitInit) return { ok: true, cwd };
  } catch (err) {
    return refused("mkdir", messageOf(err));
  }
  const problem = gitInitProblem(await runToolOffLoop("git", ["init"], { cwd, timeoutMs: GIT_INIT_TIMEOUT_MS }));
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
