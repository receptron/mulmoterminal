// @vitest-environment node
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { makeTempDir } from "../../../support/tempDir.js";
import { chmodSync, existsSync, rmSync, writeFileSync, mkdirSync, symlinkSync } from "node:fs";
import { execFileSync } from "node:child_process";
import path from "node:path";

import {
  groupsForDirectoryConfig,
  absentUnderADirectory,
  realpathOr,
  guiMcpUrlTemplate,
  registeredGuiMcpGroups,
} from "../../../../server/infra/process/gui-mcp-registration.js";
import { TOOL_GROUPS } from "../../../../common/toolGroups.js";

// The url is registered ONCE, into the user's own Claude Code config, and then read at every
// connect. It has to stay a template: the port and session id are only known per spawn, and
// Claude Code is what expands them (verified against the real CLI).
describe("guiMcpUrlTemplate", () => {
  it("leaves the port and session id as ${VAR} for Claude Code to expand", () => {
    expect(guiMcpUrlTemplate("render")).toBe("http://127.0.0.1:${MULMOTERMINAL_PORT}/api/mcp/render/${MULMOTERMINAL_SESSION_ID}");
  });

  it("puts the group in the path, so one server id maps to one group", () => {
    expect(guiMcpUrlTemplate("data")).toContain("/api/mcp/data/");
    expect(guiMcpUrlTemplate("external")).toContain("/api/mcp/external/");
  });

  // 127.0.0.1 rather than localhost, for the same reason mcp-config.ts uses it: an IPv6/IPv4
  // resolution mismatch against the server's listen address.
  it("addresses the loopback numerically", () => {
    expect(guiMcpUrlTemplate("render").startsWith("http://127.0.0.1:")).toBe(true);
  });
});

// Read from the config FILES, never by running `claude mcp list` — that command health-checks
// every registered server first, and the launcher was paying that wait before it could draw the
// Canvas switch.
describe("registeredGuiMcpGroups", () => {
  let root = "";
  let home = "";
  let cwd = "";
  const previousConfigDir = process.env.CLAUDE_CONFIG_DIR;

  const writeClaudeConfig = (value: unknown) => writeFileSync(path.join(home, ".claude.json"), JSON.stringify(value));

  beforeEach(() => {
    // realpath'd: on macOS the temp dir is itself behind a symlink (/var -> /private/var), which
    // would make every path in here exercise the symlink case by accident.
    // realpathSync.NATIVE, like the production code: on Windows the JS implementation leaves an
    // 8.3 short component alone (C:\Users\RUNNER~1) while the native one expands it
    // (…\runneradmin), so a fixture built with the JS version is spelled differently from what
    // the code under test resolves, and the comparison fails for a reason that has nothing to do
    // with symlinks. On macOS both expand /var -> /private/var, which is why this was already
    // realpath'd at all.
    root = makeTempDir("gui-mcp-");
    home = path.join(root, "home");
    cwd = path.join(root, "repo");
    mkdirSync(home);
    mkdirSync(cwd);
    process.env.CLAUDE_CONFIG_DIR = home;
  });

  afterEach(() => {
    if (previousConfigDir === undefined) delete process.env.CLAUDE_CONFIG_DIR;
    else process.env.CLAUDE_CONFIG_DIR = previousConfigDir;
    rmSync(root, { recursive: true, force: true });
  });

  it("reports the groups registered for this directory in local scope", async () => {
    writeClaudeConfig({ projects: { [cwd]: { mcpServers: { "mulmoterminal-render": { type: "http" } } } } });
    expect(await registeredGuiMcpGroups(cwd, TOOL_GROUPS)).toEqual(["render"]);
  });

  // Local scope is keyed by directory: another project's registration is not this one's.
  it("does not report a group registered for a different directory", async () => {
    writeClaudeConfig({ projects: { [path.join(root, "elsewhere")]: { mcpServers: { "mulmoterminal-render": {} } } } });
    expect(await registeredGuiMcpGroups(cwd, TOOL_GROUPS)).toEqual([]);
  });

  // The three scopes `claude mcp list` merges are the three the session will actually get.
  it("also counts user scope and the repo's .mcp.json", async () => {
    writeClaudeConfig({ mcpServers: { "mulmoterminal-media": {} } });
    writeFileSync(path.join(cwd, ".mcp.json"), JSON.stringify({ mcpServers: { "mulmoterminal-data": {} } }));
    expect((await registeredGuiMcpGroups(cwd, TOOL_GROUPS)).sort()).toEqual(["data", "media"]);
  });

  // Project scope is a WALK, not a single file: measured against the real CLI, a cell launched in
  // /repo/packages/app is served by /repo/.mcp.json. Reading only the leaf reported the switch as
  // off on a directory that has it.
  it("finds a .mcp.json in an ancestor directory", async () => {
    const deep = path.join(cwd, "packages", "app");
    mkdirSync(deep, { recursive: true });
    writeFileSync(path.join(cwd, ".mcp.json"), JSON.stringify({ mcpServers: { "mulmoterminal-render": {} } }));
    expect(await registeredGuiMcpGroups(deep, TOOL_GROUPS)).toEqual(["render"]);
  });

  // A FIFO holds a read until a writer comes, so one named .mcp.json (here or in an ancestor) or as
  // the Claude config would hang every spawn that asks. It is not read, and since it says nothing
  // about what is registered, the lookup fails rather than answer "none" (#4048).
  const mkfifo = ["/usr/bin/mkfifo", "/bin/mkfifo"].find((candidate) => existsSync(candidate));
  it.skipIf(!mkfifo).each([
    ["in the directory", (deep: string) => path.join(deep, ".mcp.json")],
    ["in an ancestor", () => path.join(cwd, ".mcp.json")],
    ["as the Claude config", () => path.join(home, ".claude.json")],
  ])("fails, without waiting for a writer, on a FIFO %s", async (_label, where) => {
    const deep = path.join(cwd, "packages", "app");
    mkdirSync(deep, { recursive: true });
    execFileSync(String(mkfifo), [where(deep)]);
    await expect(registeredGuiMcpGroups(deep, TOOL_GROUPS)).rejects.toThrow();
  });

  // Also measured: a nearer file does not shadow a farther one, they merge — and the walk crosses
  // above a git root, so it is a directory walk rather than a repo lookup.
  it("merges the files up the tree rather than stopping at the nearest", async () => {
    const deep = path.join(cwd, "packages", "app");
    mkdirSync(deep, { recursive: true });
    writeFileSync(path.join(cwd, ".mcp.json"), JSON.stringify({ mcpServers: { "mulmoterminal-render": {} } }));
    writeFileSync(path.join(deep, ".mcp.json"), JSON.stringify({ mcpServers: { "mulmoterminal-data": {} } }));
    expect((await registeredGuiMcpGroups(deep, TOOL_GROUPS)).sort()).toEqual(["data", "render"]);
  });

  // Claude Code keys local scope by its own resolved cwd; ours is canonicalized only lexically.
  it("matches a directory reached through a symlink", async () => {
    const link = path.join(root, "link");
    symlinkSync(cwd, link);
    writeClaudeConfig({ projects: { [cwd]: { mcpServers: { "mulmoterminal-render": {} } } } });
    expect(await registeredGuiMcpGroups(link, TOOL_GROUPS)).toEqual(["render"]);
  });

  it("fails when the Claude config directory is a file", async () => {
    const file = path.join(root, "not-a-dir");
    writeFileSync(file, "");
    process.env.CLAUDE_CONFIG_DIR = file;
    await expect(registeredGuiMcpGroups(cwd, TOOL_GROUPS)).rejects.toThrow();
  });

  it("fails when a file sits further up the Claude config directory's path", async () => {
    const file = path.join(root, "not-a-dir");
    writeFileSync(file, "");
    process.env.CLAUDE_CONFIG_DIR = path.join(file, "deeper");
    await expect(registeredGuiMcpGroups(cwd, TOOL_GROUPS)).rejects.toThrow();
  });

  it("reads a Claude config directory that does not exist yet as nothing registered", async () => {
    process.env.CLAUDE_CONFIG_DIR = path.join(root, "absent", "deeper");
    expect(await registeredGuiMcpGroups(cwd, TOOL_GROUPS)).toEqual([]);
  });

  // Its target may be on a volume that is not mounted right now; that says nothing about what is in it.
  it.skipIf(process.platform === "win32").each([
    ["the Claude config", () => symlinkSync(path.join(root, "gone.json"), path.join(home, ".claude.json"))],
    ["a .mcp.json", () => symlinkSync(path.join(root, "gone.json"), path.join(cwd, ".mcp.json"))],
    [
      "the Claude config directory",
      () => {
        symlinkSync(path.join(root, "gone-dir"), path.join(root, "linked-home"));
        process.env.CLAUDE_CONFIG_DIR = path.join(root, "linked-home");
      },
    ],
  ])("fails when %s is a dangling link", async (_label, link) => {
    rmSync(path.join(home, ".claude.json"), { force: true });
    link();
    await expect(registeredGuiMcpGroups(cwd, TOOL_GROUPS)).rejects.toThrow(/neither readable nor absent/u);
    expect(await groupsForDirectoryConfig(cwd)).toBeNull();
  });

  it("reads a missing config as nothing registered", async () => {
    expect(await registeredGuiMcpGroups(cwd, TOOL_GROUPS)).toEqual([]);
  });

  // The file is rewritten live by Claude Code, so a read can land mid-write. That says nothing about
  // what is registered, and a caller rewriting a shared file from "none" would remove entries.
  it.each([
    ["half-written", "{ half-writ"],
    ["not an object", "[]"],
    ["empty", ""],
  ])("fails on a Claude config that is %s", async (_label, body) => {
    writeFileSync(path.join(home, ".claude.json"), body);
    await expect(registeredGuiMcpGroups(cwd, TOOL_GROUPS)).rejects.toThrow();
  });

  // A map present in a shape the reader does not know is not evidence that nothing is registered.
  it.each([
    ["the user config's mcpServers", () => writeClaudeConfig({ mcpServers: [] })],
    ["the user config's projects", () => writeClaudeConfig({ projects: "x" })],
    ["this directory's project entry", () => writeClaudeConfig({ projects: { [cwd]: [] } })],
    ["this directory's project mcpServers", () => writeClaudeConfig({ projects: { [cwd]: { mcpServers: 1 } } })],
    ["a .mcp.json's mcpServers", () => writeFileSync(path.join(cwd, ".mcp.json"), JSON.stringify({ mcpServers: [] }))],
  ])("fails when %s is not a map", async (_label, write) => {
    write();
    await expect(registeredGuiMcpGroups(cwd, TOOL_GROUPS)).rejects.toThrow(/not a JSON object/u);
  });

  it("names the resolved Claude config file when one of its maps is malformed", async () => {
    writeClaudeConfig({ projects: "x" });
    await expect(registeredGuiMcpGroups(cwd, TOOL_GROUPS)).rejects.toThrow(path.join(home, ".claude.json"));
  });

  // Decoding would turn the byte into U+FFFD, and a key spelled with one matches no registration.
  it("fails on a .mcp.json that is not UTF-8", async () => {
    writeFileSync(path.join(cwd, ".mcp.json"), Buffer.from("7b226d637053657276657273223a7b226d756c6d6fe9223a7b7d7d7d", "hex"));
    await expect(registeredGuiMcpGroups(cwd, TOOL_GROUPS)).rejects.toThrow(/not valid UTF-8/u);
  });

  it("ignores another directory's malformed entry and a missing map", async () => {
    writeClaudeConfig({ projects: { "/elsewhere": [] } });
    writeFileSync(path.join(cwd, ".mcp.json"), JSON.stringify({ other: true }));
    expect(await registeredGuiMcpGroups(cwd, TOOL_GROUPS)).toEqual([]);
  });

  // The parser's own message quotes the text, and the config can hold the user's secrets.
  it("names the file but not its text when it does not parse", async () => {
    writeFileSync(path.join(cwd, ".mcp.json"), '{"a":hush}');
    const err: unknown = await registeredGuiMcpGroups(cwd, TOOL_GROUPS).catch((caught: unknown) => caught);
    expect(String(err)).toContain(path.join(cwd, ".mcp.json"));
    expect(String(err)).not.toContain("hush");
  });

  it("fails on an unparsable .mcp.json up the tree", async () => {
    writeFileSync(path.join(cwd, ".mcp.json"), "{");
    await expect(registeredGuiMcpGroups(cwd, TOOL_GROUPS)).rejects.toThrow();
  });

  it.skipIf(process.platform === "win32")("fails on a config it may not read", async () => {
    writeClaudeConfig({ mcpServers: { "mulmoterminal-render": {} } });
    chmodSync(path.join(home, ".claude.json"), 0o000);
    try {
      // Root reads it anyway; the case only means something when the mode is enforced.
      if (process.getuid?.() === 0) return;
      await expect(registeredGuiMcpGroups(cwd, TOOL_GROUPS)).rejects.toThrow();
    } finally {
      chmodSync(path.join(home, ".claude.json"), 0o600);
    }
  });

  // An indexed lookup would resolve these through Object.prototype and report a group that the
  // user never registered.
  it("does not read inherited object members as registrations", async () => {
    writeClaudeConfig({ projects: { [cwd]: { mcpServers: { constructor: {}, toString: {} } } } });
    expect(await registeredGuiMcpGroups(cwd, TOOL_GROUPS)).toEqual([]);
  });
});

describe("groupsForDirectoryConfig", () => {
  let root = "";
  const previousConfigDir = process.env.CLAUDE_CONFIG_DIR;
  beforeEach(() => {
    root = makeTempDir("gui-mcp-dir-");
    mkdirSync(path.join(root, "home"));
    mkdirSync(path.join(root, "repo"));
    process.env.CLAUDE_CONFIG_DIR = path.join(root, "home");
  });
  afterEach(() => {
    if (previousConfigDir === undefined) delete process.env.CLAUDE_CONFIG_DIR;
    else process.env.CLAUDE_CONFIG_DIR = previousConfigDir;
    rmSync(root, { recursive: true, force: true });
  });

  it("answers the registered groups", async () => {
    writeFileSync(path.join(root, "home", ".claude.json"), JSON.stringify({ mcpServers: { "mulmoterminal-render": {} } }));
    expect(await groupsForDirectoryConfig(path.join(root, "repo"))).toEqual(["render"]);
  });

  // null, not []: [] would have the spawn remove every one of our entries from the shared file.
  it("answers null when the lookup failed", async () => {
    writeFileSync(path.join(root, "home", ".claude.json"), "{ half-writ");
    expect(await groupsForDirectoryConfig(path.join(root, "repo"))).toBeNull();
  });
});

// The one shape read as "not there", pinned on every platform. It deliberately refuses some setups
// that are harmless — a dangling link to a config nobody needs — because each of those is also a
// shape a real config takes while its volume is away, and reading it as "none" removes entries.
describe("absentUnderADirectory", () => {
  let root = "";
  beforeEach(() => {
    root = makeTempDir("gui-mcp-way-");
  });

  it("is true for a missing file in a directory that exists", async () => {
    expect(await absentUnderADirectory(path.join(root, "x.json"))).toBe(true);
  });

  it("is true for a missing file under missing directories under one that exists", async () => {
    expect(await absentUnderADirectory(path.join(root, "a", "b", "x.json"))).toBe(true);
  });

  it.skipIf(process.platform === "win32")("is true under a working link to a directory", async () => {
    mkdirSync(path.join(root, "real"));
    symlinkSync(path.join(root, "real"), path.join(root, "link"));
    expect(await absentUnderADirectory(path.join(root, "link", "x.json"))).toBe(true);
  });

  it("is false for a path that exists", async () => {
    writeFileSync(path.join(root, "x.json"), "{}");
    expect(await absentUnderADirectory(path.join(root, "x.json"))).toBe(false);
  });

  it("is false when a file sits where a directory should be", async () => {
    const file = path.join(root, "plain");
    writeFileSync(file, "");
    expect(await absentUnderADirectory(path.join(file, "x.json"))).toBe(false);
    expect(await absentUnderADirectory(path.join(file, "a", "x.json"))).toBe(false);
  });

  it.skipIf(process.platform === "win32")("is false for a dangling link at the file or on the way", async () => {
    symlinkSync(path.join(root, "gone.json"), path.join(root, "x.json"));
    expect(await absentUnderADirectory(path.join(root, "x.json"))).toBe(false);
    symlinkSync(path.join(root, "gone-dir"), path.join(root, "dir"));
    expect(await absentUnderADirectory(path.join(root, "dir", "x.json"))).toBe(false);
    expect(await absentUnderADirectory(path.join(root, "dir", "a", "x.json"))).toBe(false);
  });
});

describe("realpathOr", () => {
  const failingWith = (code: string) => (): string => {
    throw Object.assign(new Error(code), { code });
  };

  it("answers the resolved spelling", () => {
    expect(realpathOr("/a/link", () => "/a/real")).toBe("/a/real");
  });

  it("answers the path itself for a directory that is gone", () => {
    expect(realpathOr("/a/gone", failingWith("ENOENT"))).toBe("/a/gone");
  });

  // The resolved spelling is a key a registration may sit under; skipping it would answer with less.
  it.each(["EIO", "EACCES", "ELOOP"])("throws on %s rather than answer with the unresolved spelling", (code) => {
    expect(() => realpathOr("/a/link", failingWith(code))).toThrow(code);
  });
});
