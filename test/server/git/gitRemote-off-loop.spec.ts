// @vitest-environment node
// Reading `origin` moved from a direct spawn to `git()` (#3801). The old reader, copied verbatim,
// runs beside the new one over generated repositories; both must name the same forge, on the main
// thread and on the tool thread.
import { describe, it, expect, afterAll, afterEach } from "vitest";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, rmSync } from "node:fs";
import path from "node:path";
import { resolveRemoteForge } from "../../../server/git/gitRemote.js";
import { forgeOf } from "../../../server/git/forge-host.js";
import { git } from "../../../server/git/worktrees.js";
import { disableToolWorker, enableToolWorker } from "../../../server/git/run-tool-off-loop.js";
import { makeTempDir } from "../../support/tempDir.js";
import { seededRandom, type SeededRandom } from "../../helpers/seededRandom.js";
import { GIT_TEST_TIMEOUT_MS } from "./wtTestUtil.js";

// The old reader started `git` by name; the copy names the same binary by its full path, found on
// PATH as the shell would, so what runs is identical.
function findGit(): string {
  const found = (process.env.PATH ?? "")
    .split(path.delimiter)
    .flatMap((dir) => [path.join(dir, "git"), path.join(dir, "git.exe")])
    .find((file) => existsSync(file));
  if (!found) throw new Error("no git on PATH");
  return found;
}
const GIT_BIN = findGit();

function oldReadOriginUrl(dir: string): Promise<string | null> {
  return new Promise((resolve) => {
    const child = spawn(GIT_BIN, ["-C", dir, "config", "--get", "remote.origin.url"], { stdio: ["ignore", "pipe", "ignore"] });
    let out = "";
    child.stdout.on("data", (chunk: Buffer) => (out += chunk.toString()));
    child.on("error", () => resolve(null));
    child.on("close", () => resolve(out.trim() || null));
  });
}
const oldForge = async (dir: string) => {
  const url = await oldReadOriginUrl(dir);
  return url ? forgeOf(url) : null;
};

const SEED = Number(process.env.GIT_REMOTE_SEED ?? 3801);
const REPOS = 14;
const URLS = [
  "https://github.com/receptron/mulmoterminal.git",
  "git@github.com:receptron/mulmoterminal.git",
  "https://gitlab.com/group/sub/project.git",
  "ssh://git@gitlab.example.com:2222/a/b.git",
  "/local/path/to/bare.git",
  "https://example.com/有効/リポ.git",
];
const dirs: string[] = [];
afterAll(() => dirs.forEach((dir) => rmSync(dir, { recursive: true, force: true })));
afterEach(async () => disableToolWorker());

async function makeDir(random: SeededRandom): Promise<string> {
  const dir = makeTempDir("mt-git-remote-");
  dirs.push(dir);
  const kind = random.pick(["origin", "origin", "two-origins", "no-origin", "not-repo", "missing"]);
  if (kind === "missing") return path.join(dir, "does-not-exist");
  if (kind === "not-repo") return dir;
  await git(["init", "-q"], dir);
  if (kind === "origin") await git(["remote", "add", "origin", random.pick(URLS)], dir);
  if (kind === "two-origins") {
    await git(["config", "--add", "remote.origin.url", random.pick(URLS)], dir);
    await git(["config", "--add", "remote.origin.url", random.pick(URLS)], dir);
  }
  if (random.below(3) === 0) {
    mkdirSync(path.join(dir, "deep", "er"), { recursive: true });
    return path.join(dir, "deep", "er");
  }
  return dir;
}

describe("resolveRemoteForge after the move to git()", () => {
  it.each([
    ["on the main thread", false],
    ["on the tool thread", true],
  ])(
    "names the same forge as the old reader, %s",
    async (_label, onThread) => {
      if (onThread) enableToolWorker();
      const random = seededRandom(SEED);
      for (let n = 0; n < REPOS; n++) {
        const dir = await makeDir(random);
        expect(await resolveRemoteForge(dir), `seed ${SEED}, repository ${n} (${dir})`).toEqual(await oldForge(dir));
      }
    },
    GIT_TEST_TIMEOUT_MS * 4,
  );
});
