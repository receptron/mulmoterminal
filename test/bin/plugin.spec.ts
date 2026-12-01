// @vitest-environment node
//
// `mulmoterminal plugin …` against a real workspace folder, with the network faked: which ledger it
// edits, that nothing is written without an answer, and the whole add → list → remove round trip.
import { afterAll, describe, it, expect } from "vitest";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathKind, runPluginCommand, type PluginEffects } from "../../bin/plugin.js";
import type { PathKind } from "../../bin/plugin-command.js";
import { pluginPathsFor } from "../../bin/plugin-paths.js";
import { runtimePluginPaths } from "../../server/infra/tools/runtime-plugins.js";

// An absolute path, so the fixture does not run whatever `tar` is first on PATH; the specs that build
// one are skipped on Windows, which keeps its tar elsewhere.
const TAR = "/usr/bin/tar";
const POSIX_ONLY = process.platform === "win32";

const made: string[] = [];
const scratch = () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "mt-plugin-cli-"));
  made.push(dir);
  return dir;
};
afterAll(() => made.forEach((dir) => rmSync(dir, { recursive: true, force: true })));

/** What is at `abs` on the real disk, as bin/plugin.js answers it. */
function kindOnDisk(abs: string): PathKind {
  if (!existsSync(abs)) return "none";
  const info = statSync(abs);
  if (info.isDirectory()) return "directory";
  return info.isFile() ? "file" : "other";
}

function effectsFor(workspace: string, over: Partial<PluginEffects> = {}) {
  const out: string[] = [];
  const err: string[] = [];
  const effects: PluginEffects = {
    fetch: () => Promise.resolve(new Response("nope", { status: 404 })),
    ask: () => Promise.resolve("no"),
    isTTY: true,
    env: {},
    cwd: workspace,
    isDirectory: (abs) => existsSync(abs) && statSync(abs).isDirectory(),
    pathKind: kindOnDisk,
    out: (line) => out.push(line),
    err: (line) => err.push(line),
    ...over,
  };
  return { effects, out, err };
}

/** What a declined or failed add may leave in `plugins/`: nothing, or only the folder itself. */
const pluginFilesIn = (workspace: string): string[] => {
  const { pluginsDir } = pluginPathsFor(workspace);
  return existsSync(pluginsDir) ? readdirSync(pluginsDir) : [];
};

/** A registry serving one version of `name` whose tarball is a real package. */
function registryFor(name: string, version: string) {
  const stage = scratch();
  mkdirSync(path.join(stage, "package", "dist"), { recursive: true });
  writeFileSync(path.join(stage, "package", "package.json"), JSON.stringify({ name, version, main: "./dist/index.js" }));
  writeFileSync(path.join(stage, "package", "dist", "index.js"), "export const TOOL_DEFINITION = {};\n");
  const tgz = path.join(stage, "out.tgz");
  execFileSync(TAR, ["-czf", tgz, "-C", stage, "package"]);
  const bytes = readFileSync(tgz);
  const integrity = `sha512-${createHash("sha512").update(bytes).digest("base64")}`;
  const tarball = `https://registry.npmjs.org/${name}/-/${name}-${version}.tgz`;
  const packument = { name, "dist-tags": { latest: version }, versions: { [version]: { name, version, dist: { tarball, integrity } } } };
  const fetch: typeof globalThis.fetch = (input) =>
    Promise.resolve(String(input) === tarball ? new Response(new Uint8Array(bytes)) : new Response(JSON.stringify(packument)));
  return fetch;
}

describe("the ledger the command edits", () => {
  it("is the one the server reads for the same workspace", () => {
    const server = runtimePluginPaths("/w");
    expect(pluginPathsFor("/w")).toEqual({ pluginsDir: server.pluginsDir, ledgerPath: server.ledger, cacheDir: server.cacheDir });
  });

  it("is under --cwd, then CLAUDE_CWD, then the current directory — the launcher's own rule", async () => {
    const here = scratch();
    mkdirSync(path.join(here, "sub"));
    const run = async (args: string[], env: Record<string, string>) => {
      const { effects, out } = effectsFor(here, { env });
      await runPluginCommand(["list", ...args], effects);
      return out[0];
    };
    expect(await run([], {})).toBe(`Ledger: ${path.join(here, "plugins", "plugins.json")}`);
    expect(await run([], { CLAUDE_CWD: "/claude" })).toBe(`Ledger: ${path.join(path.resolve(here, "/claude"), "plugins", "plugins.json")}`);
    expect(await run(["--cwd", "sub"], { CLAUDE_CWD: "/claude" })).toBe(`Ledger: ${path.join(here, "sub", "plugins", "plugins.json")}`);
  });
});

describe("an explicit --cwd that is not a directory", () => {
  it("is refused before any ledger is named, as the launcher refuses it", async () => {
    const here = scratch();
    const missing = path.join(here, "typo");
    for (const args of [["list"], ["remove", "p"], ["add", "p", "--yes"]]) {
      const { effects, out, err } = effectsFor(here);
      expect(await runPluginCommand([...args, "--cwd", "typo"], effects)).toBe(2);
      expect(out).toEqual([]);
      expect(err).toEqual([`--cwd is not a directory: ${missing}`]);
    }
    expect(existsSync(missing)).toBe(false);
  });

  it("is not required of CLAUDE_CWD, which names the workspace the server creates", async () => {
    const here = scratch();
    const { effects, out } = effectsFor(here, { env: { CLAUDE_CWD: path.join(here, "fresh") } });
    expect(await runPluginCommand(["list"], effects)).toBe(0);
    expect(out[0]).toBe(`Ledger: ${path.join(here, "fresh", "plugins", "plugins.json")}`);
  });
});

describe("mulmoterminal plugin", () => {
  it("refuses add with no terminal and no --yes, before downloading anything", async () => {
    const workspace = scratch();
    let fetched = false;
    const { effects, err } = effectsFor(workspace, { isTTY: false, fetch: () => ((fetched = true), Promise.resolve(new Response(""))) });
    expect(await runPluginCommand(["add", "p"], effects)).toBe(2);
    expect(fetched).toBe(false);
    expect(err.join("\n")).toMatch(/pass --yes/);
  });

  it("installs nothing when the answer is not yes", { skip: POSIX_ONLY }, async () => {
    const workspace = scratch();
    const declined = effectsFor(workspace, { fetch: registryFor("p", "1.0.0") });
    expect(await runPluginCommand(["add", "p"], declined.effects)).toBe(1);
    expect(declined.out).toContain("Not installed.");
    expect(pluginFilesIn(workspace)).toEqual([]);
  });

  it("reports a download failure with its URL", async () => {
    const workspace = scratch();
    const failing = effectsFor(workspace);
    expect(await runPluginCommand(["add", "p", "--yes"], failing.effects)).toBe(1);
    expect(failing.err.join("\n")).toMatch(/registry\.npmjs\.org\/p.*404/);
    expect(pluginFilesIn(workspace)).toEqual([]);
  });

  it("adds, lists and removes a plugin, editing only the workspace's ledger", { skip: POSIX_ONLY }, async () => {
    const workspace = scratch();
    const fetch = registryFor("p", "1.0.0");
    const added = effectsFor(workspace, { fetch, ask: () => Promise.resolve("yes") });
    expect(await runPluginCommand(["add", "p"], added.effects)).toBe(0);
    expect(added.out).toContain("About to install p@1.0.0");
    expect(added.out).toContain("Installed p@1.0.0.");
    const listed = effectsFor(workspace);
    expect(await runPluginCommand(["list"], listed.effects)).toBe(0);
    expect(listed.out[1]).toMatch(/^p@1\.0\.0 {2}npm:p@1\.0\.0 {2}installed /);
    const removed = effectsFor(workspace);
    expect(await runPluginCommand(["remove", "p"], removed.effects)).toBe(0);
    expect(JSON.parse(readFileSync(pluginPathsFor(workspace).ledgerPath, "utf-8"))).toEqual([]);
    expect(await runPluginCommand(["remove", "p"], effectsFor(workspace).effects)).toBe(1);
  });

  it("treats an unanswered question as no, and asks nothing with --yes", { skip: POSIX_ONLY }, async () => {
    const workspace = scratch();
    const fetch = registryFor("p", "1.0.0");
    const unanswered = effectsFor(workspace, { fetch, ask: () => Promise.resolve("unanswered") });
    expect(await runPluginCommand(["add", "p"], unanswered.effects)).toBe(1);
    expect(pluginFilesIn(workspace)).toEqual([]);
    let asked = false;
    const yes = effectsFor(workspace, { fetch, isTTY: false, ask: () => ((asked = true), Promise.resolve("no")) });
    expect(await runPluginCommand(["add", "p", "--yes"], yes.effects)).toBe(0);
    expect(asked).toBe(false);
  });

  it("reports a ledger it will not read instead of listing it as empty", async () => {
    const workspace = scratch();
    mkdirSync(path.join(workspace, "plugins"));
    writeFileSync(pluginPathsFor(workspace).ledgerPath, "{not json");
    const { effects, err } = effectsFor(workspace);
    expect(await runPluginCommand(["list"], effects)).toBe(1);
    expect(err).toHaveLength(1);
  });
});

describe("installing from GitHub with GITHUB_TOKEN (#3705)", () => {
  const TOKEN = "test-token-value-3705";
  /** GitHub answering 404 to everything, as it does for a private repository it is not shown. */
  const githubThatHides = () => {
    const authorizations: (string | null)[] = [];
    const fetch: typeof globalThis.fetch = (_input, init) => {
      authorizations.push(new Headers(init?.headers).get("authorization"));
      return Promise.resolve(new Response("Not Found", { status: 404 }));
    };
    return { fetch, authorizations };
  };

  it("sends the token to GitHub's API, and prints it nowhere", async () => {
    const github = githubThatHides();
    const { effects, out, err } = effectsFor(scratch(), { fetch: github.fetch, env: { GITHUB_TOKEN: TOKEN } });
    expect(await runPluginCommand(["add", "github:o/private#v1", "--yes"], effects)).toBe(1);
    expect(github.authorizations).toContain(`Bearer ${TOKEN}`);
    expect([...out, ...err].join("\n")).not.toContain(TOKEN);
    expect(err.join("\n")).not.toContain("If the repository is private");
  });

  it("without one, sends no authorization and says a private repository needs GITHUB_TOKEN", async () => {
    const github = githubThatHides();
    const { effects, err } = effectsFor(scratch(), { fetch: github.fetch });
    expect(await runPluginCommand(["add", "github:o/private#v1", "--yes"], effects)).toBe(1);
    expect(github.authorizations.every((value) => value === null)).toBe(true);
    expect(err).toContain("If the repository is private, set GITHUB_TOKEN to a token that can read it in this shell.");
  });

  it("adds no such line to an npm source that is not found", async () => {
    const { effects, err } = effectsFor(scratch());
    await runPluginCommand(["add", "@scope/missing", "--yes"], effects);
    expect(err.join("\n")).not.toContain("GITHUB_TOKEN");
  });
});

describe("adding a package file on disk (#3721)", () => {
  /** A real package file `<dir>/<name>-<version>.tgz`, as `npm pack` would leave it. */
  function packedIn(dir: string, name: string, version: string): string {
    const stage = scratch();
    mkdirSync(path.join(stage, "package", "dist"), { recursive: true });
    writeFileSync(path.join(stage, "package", "package.json"), JSON.stringify({ name, version, main: "./dist/index.js" }));
    writeFileSync(path.join(stage, "package", "dist", "index.js"), "export const TOOL_DEFINITION = {};\n");
    const file = path.join(dir, `${name}-${version}.tgz`);
    execFileSync(TAR, ["-czf", file, "-C", stage, "package"]);
    return file;
  }
  const offline: PluginEffects["fetch"] = () => Promise.reject(new Error("a package file must not reach the network"));

  it.skipIf(POSIX_ONLY)("installs ./<name>.tgz from the folder the command runs in, with no network", async () => {
    const workspace = scratch();
    const project = scratch();
    const file = packedIn(project, "my-plugin", "0.1.0");
    const { effects, out } = effectsFor(project, { fetch: offline });
    expect(await runPluginCommand(["add", "./my-plugin-0.1.0.tgz", "--yes", "--cwd", workspace], effects)).toBe(0);
    expect(out).toContain(`  from file:${file}`);
    const ledger = JSON.parse(readFileSync(pluginPathsFor(workspace).ledgerPath, "utf-8"));
    expect(ledger).toEqual([expect.objectContaining({ name: "my-plugin", version: "0.1.0", source: `file:${file}` })]);
  });

  it("pathKind answers without throwing, even where stat fails", () => {
    const dir = scratch();
    const file = path.join(dir, "p.tgz");
    writeFileSync(file, "x");
    expect(pathKind(file)).toBe("file");
    expect(pathKind(dir)).toBe("directory");
    expect(pathKind(path.join(dir, "missing.tgz"))).toBe("none");
    // Below a file, stat fails with ENOTDIR rather than ENOENT.
    expect(pathKind(path.join(file, "inner.tgz"))).toBe("none");
  });

  it("does not crash on a path nothing can be read at — core says why", async () => {
    const workspace = scratch();
    const project = scratch();
    writeFileSync(path.join(project, "not-a-folder.tgz"), "x");
    const { effects, err } = effectsFor(project, { fetch: offline, pathKind: () => "none" });
    // A path below a file: stat fails with ENOTDIR, which the CLI must turn into a refusal, not a throw.
    expect(await runPluginCommand(["add", "./not-a-folder.tgz/inner.tgz", "--yes", "--cwd", workspace], effects)).toBe(1);
    expect(err.join("\n")).toMatch(/could not be read/);
  });

  it("refuses a plugin folder and says to pack it, writing nothing", async () => {
    const workspace = scratch();
    const project = scratch();
    mkdirSync(path.join(project, "my-plugin"));
    const { effects, err } = effectsFor(project, { fetch: offline });
    expect(await runPluginCommand(["add", "./my-plugin", "--yes", "--cwd", workspace], effects)).toBe(2);
    expect(err[0]).toBe(`${path.join(project, "my-plugin")} is a folder: run \`npm pack\` in it, then add the .tgz it makes`);
    expect(pluginFilesIn(workspace)).toEqual([]);
  });
});
