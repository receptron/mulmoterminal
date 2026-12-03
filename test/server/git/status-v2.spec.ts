// @vitest-environment node
import { describe, it, expect, afterAll } from "vitest";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { parseStatusV2 } from "../../../server/git/status-v2.js";
import { gitStatus, readGitStatusParts } from "../../../server/git/git-status.js";
import { git } from "../../../server/git/worktrees.js";
import { makeTempDir } from "../../support/tempDir.js";
import { seededRandom, type SeededRandom } from "../../helpers/seededRandom.js";
import { GIT_TEST_TIMEOUT_MS } from "./wtTestUtil.js";

describe("parseStatusV2", () => {
  it("reads a branch with an upstream, and counts every kind of entry once", () => {
    const out = [
      "# branch.oid 1234567890abcdef1234567890abcdef12345678",
      "# branch.head main",
      "# branch.upstream origin/main",
      "# branch.ab +2 -3",
      "1 .M N... 100644 100644 100644 aaa bbb README.md",
      "2 R. N... 100644 100644 100644 aaa bbb R100 new name.txt\told name.txt",
      "u UU N... 100644 100644 100644 100644 aaa bbb ccc conflict.txt",
      "? untracked file.txt",
      "",
    ].join("\n");
    expect(parseStatusV2(out)).toEqual({ branch: "main", detached: false, dirty: 4, ahead: 2, behind: 3, upstream: true });
  });

  it("reads a detached HEAD", () => {
    expect(parseStatusV2("# branch.oid abc\n# branch.head (detached)\n")).toEqual({
      branch: null,
      detached: true,
      dirty: 0,
      ahead: 0,
      behind: 0,
      upstream: false,
    });
  });

  it("reads an unborn branch, which has no commit yet", () => {
    expect(parseStatusV2("# branch.oid (initial)\n# branch.head main\n? a\n")?.branch).toBe("main");
  });

  // A tracking branch whose remote branch is gone: the upstream is named but cannot be counted against.
  it("has no upstream when branch.ab is missing, even with branch.upstream named", () => {
    expect(parseStatusV2("# branch.oid abc\n# branch.head topic\n# branch.upstream origin/topic\n")).toMatchObject({ upstream: false, ahead: 0, behind: 0 });
  });

  it("keeps a branch name with slashes and dots whole", () => {
    expect(parseStatusV2("# branch.oid abc\n# branch.head feat/a.b-c\n")?.branch).toBe("feat/a.b-c");
  });

  it.each([
    ["nothing", ""],
    ["only blank lines", "\n\n"],
    ["v1 output", " M README.md\n?? x\n"],
    ["a header without branch.head", "# branch.oid abc\n"],
  ])("is null for %s", (_label, out) => {
    expect(parseStatusV2(out)).toBeNull();
  });

  it("ignores a malformed branch.ab rather than reading numbers out of it", () => {
    expect(parseStatusV2("# branch.oid abc\n# branch.head main\n# branch.ab +x -1\n")).toMatchObject({ upstream: false, ahead: 0, behind: 0 });
  });
});

// The one-process read against the long way it replaces, on real repositories in states drawn from
// a seed: whatever the state, both must say the same thing.
describe("gitStatus in one process answers as the long way does", () => {
  const SEED = Number(process.env.STATUS_V2_SEED ?? 3801);
  const REPOS = 16;
  const dirs: string[] = [];
  afterAll(() => dirs.forEach((dir) => rmSync(dir, { recursive: true, force: true })));

  const must = async (cwd: string, ...args: string[]): Promise<void> => {
    const res = await git(args, cwd);
    if (!res.ok) throw new Error(`git ${args.join(" ")} failed in ${cwd}`);
  };
  const write = (dir: string, name: string, text: string): void => {
    mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    writeFileSync(path.join(dir, name), text);
  };
  const NAMES = ["a.txt", "with space.txt", "日本語.md", "deep/nested/b.ts", "c"];

  async function commit(dir: string, random: SeededRandom, label: string): Promise<void> {
    write(dir, random.pick(NAMES), `${label} ${random.below(1000)}\n`);
    await must(dir, "add", "-A");
    await must(dir, "commit", "-q", "-m", label);
  }

  async function initRepo(random: SeededRandom): Promise<string> {
    const dir = makeTempDir("mt-status-v2-");
    dirs.push(dir);
    await must(dir, "init", "-q", "-b", random.pick(["main", "feat/x.y"]));
    await must(dir, "config", "user.email", "t@t.t");
    await must(dir, "config", "user.name", "t");
    return dir;
  }

  /** A bare remote the repo tracks, then commits on either side, or the remote branch deleted. */
  async function withUpstream(dir: string, random: SeededRandom): Promise<void> {
    const remote = makeTempDir("mt-status-v2-remote-");
    dirs.push(remote);
    await must(remote, "init", "-q", "--bare");
    await must(dir, "remote", "add", "origin", remote);
    await must(dir, "push", "-q", "-u", "origin", "HEAD");
    const branch = (await git(["symbolic-ref", "--short", "HEAD"], dir)).stdout.trim();
    const ahead = random.below(3);
    for (let i = 0; i < ahead; i++) await commit(dir, random, `ahead ${i}`);
    const behind = random.below(3);
    if (behind > 0) {
      const other = makeTempDir("mt-status-v2-other-");
      dirs.push(other);
      await must(other, "clone", "-q", remote, ".");
      await must(other, "config", "user.email", "t@t.t");
      await must(other, "config", "user.name", "t");
      for (let i = 0; i < behind; i++) await commit(other, random, `behind ${i}`);
      await must(other, "push", "-q", "origin", "HEAD");
      await must(dir, "fetch", "-q", "origin");
    }
    // The tracking branch's remote branch deleted, and the local copy of it pruned: the upstream is
    // still configured but no longer resolves.
    if (random.below(3) === 0) {
      await must(remote, "update-ref", "-d", `refs/heads/${branch}`);
      await must(dir, "fetch", "-q", "--prune", "origin");
    }
  }

  async function makeDirty(dir: string, random: SeededRandom): Promise<void> {
    const edits = random.below(5);
    for (let i = 0; i < edits; i++) {
      const kind = random.pick(["modify", "stage", "untracked", "delete", "rename"]);
      const name = random.pick(NAMES);
      if (kind === "untracked") write(dir, `new ${i}/${name}`, "x\n");
      else if (kind === "delete") await git(["rm", "-q", "--ignore-unmatch", name], dir);
      else if (kind === "rename") await git(["mv", "-k", name, `moved ${i}.txt`], dir);
      else {
        write(dir, name, `edit ${i}\n`);
        if (kind === "stage") await must(dir, "add", "--", name);
      }
    }
  }

  async function makeRepo(random: SeededRandom): Promise<string> {
    const dir = await initRepo(random);
    if (random.below(6) === 0) {
      write(dir, "first.txt", "unborn\n");
      return dir;
    }
    const commits = 1 + random.below(3);
    for (let i = 0; i < commits; i++) await commit(dir, random, `c${i}`);
    if (random.below(2) === 0) await withUpstream(dir, random);
    if (random.below(5) === 0) await must(dir, "checkout", "-q", "--detach", "HEAD");
    await makeDirty(dir, random);
    return random.below(3) === 0 ? path.join(dir, "deep") : dir;
  }

  it(
    "says the same for every generated repository",
    async () => {
      const random = seededRandom(SEED);
      for (let n = 0; n < REPOS; n++) {
        const cwd = await makeRepo(random);
        mkdirSync(cwd, { recursive: true });
        const [one, parts] = [await gitStatus(cwd, { fresh: true }), await readGitStatusParts(cwd)];
        expect(one, `seed ${SEED}, repository ${n} (${cwd})`).toEqual(parts);
      }
    },
    GIT_TEST_TIMEOUT_MS * 4,
  );
});
