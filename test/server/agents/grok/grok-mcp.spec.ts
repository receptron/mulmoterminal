// @vitest-environment node
import { describe, it, expect, afterEach, vi } from "vitest";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import os from "node:os";
import { grokAdapter } from "../../../../server/agents/grok/grok.js";
import {
  declaredGuiMcpServers,
  syncGrokMcpConfig,
  planGrokMcpSync,
  grokMcpConfigFile,
  grokMcpAddArgs,
  grokMcpRemoveArgs,
} from "../../../../server/agents/grok/grok-mcp.js";

const dirs: string[] = [];
const withConfig = (toml: string | null): string => {
  const cwd = mkdtempSync(path.join(os.tmpdir(), "grok-mcp-"));
  dirs.push(cwd);
  if (toml !== null) {
    mkdirSync(path.join(cwd, ".grok"), { recursive: true });
    writeFileSync(grokMcpConfigFile(cwd), toml, "utf8");
  }
  return cwd;
};

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

// The shape `grok mcp add -s project -t stdio -e …` really writes (grok 0.2.118).
const RENDER_ENTRY = `[mcp_servers.mulmoterminal-render]
command = "/usr/bin/node"
args = ["/app/bridge.mjs"]
enabled = true

[mcp_servers.mulmoterminal-render.env]
MULMOTERMINAL_TOOL_GROUP = "render"
`;

describe("declaredGuiMcpServers", () => {
  it("is empty for a directory with no grok config", () => {
    expect(declaredGuiMcpServers(grokMcpConfigFile(withConfig(null)))?.size).toBe(0);
  });

  it("finds the entries we wrote", () => {
    expect([...(declaredGuiMcpServers(grokMcpConfigFile(withConfig(RENDER_ENTRY))) ?? [])]).toEqual(["mulmoterminal-render"]);
  });

  // The restraint that matters: a server the USER registered is not ours and must never appear in
  // a removal list.
  it("ignores servers we do not own", () => {
    const cwd = withConfig(`[mcp_servers.playwright]\ncommand = "npx"\n\n${RENDER_ENTRY}`);
    expect([...(declaredGuiMcpServers(grokMcpConfigFile(cwd)) ?? [])]).toEqual(["mulmoterminal-render"]);
  });

  // `null` stops the sync: a config that cannot be read says nothing about what is registered.
  it("cannot say for a path that is not a regular file", () => {
    const cwd = withConfig(null);
    mkdirSync(grokMcpConfigFile(cwd), { recursive: true });
    expect(declaredGuiMcpServers(grokMcpConfigFile(cwd))).toBeNull();
  });

  const mkfifo = ["/usr/bin/mkfifo", "/bin/mkfifo"].find((candidate) => existsSync(candidate));
  it.skipIf(!mkfifo)("cannot say for a FIFO, and does not wait for a writer", () => {
    const cwd = withConfig(null);
    mkdirSync(path.join(cwd, ".grok"), { recursive: true });
    execFileSync(String(mkfifo), [grokMcpConfigFile(cwd)]);
    expect(declaredGuiMcpServers(grokMcpConfigFile(cwd))).toBeNull();
  });
});

// The ordering bug this file exists to prevent a second time. `grok mcp add` ends in
// `<command> -- <args…>`, and EVERYTHING after the `--` is handed to the server being registered —
// so a `-s project` appended at the end never reaches grok, the add silently falls back to USER
// scope, and the entries land in `~/.grok/config.toml`, where every directory on the machine gets
// them. It exits 0 and writes nothing to the project file, so only looking at the file finds it.
describe("grok mcp argv", () => {
  const bridge = { command: "/usr/bin/node", args: ["/app/bridge.mjs"] };

  it("puts the scope before the command word, and the bridge args after the --", () => {
    expect(grokMcpAddArgs("mulmoterminal-render", "render", bridge)).toEqual([
      "add",
      "mulmoterminal-render",
      "-s",
      "project",
      "-t",
      "stdio",
      "-e",
      "MULMOTERMINAL_TOOL_GROUP=render",
      "/usr/bin/node",
      "--",
      "/app/bridge.mjs",
    ]);
  });

  it("never leaves the scope flag after the separator", () => {
    const args = grokMcpAddArgs("mulmoterminal-media", "media", bridge);
    expect(args.indexOf("-s")).toBeLessThan(args.indexOf("--"));
  });

  // `remove` without a scope searches EVERY scope, so an un-scoped remove could delete a
  // user-scope server someone registered themselves.
  it("scopes the removal too", () => {
    expect(grokMcpRemoveArgs("mulmoterminal-render")).toEqual(["remove", "mulmoterminal-render", "-s", "project"]);
  });
});

describe("planGrokMcpSync", () => {
  it("registers the groups a directory switched on", () => {
    expect(planGrokMcpSync(new Set(), ["render", "data"])).toEqual({ add: ["mulmoterminal-render", "mulmoterminal-data"], remove: [] });
  });

  it("does nothing when the file already says what it should", () => {
    expect(planGrokMcpSync(new Set(["mulmoterminal-render"]), ["render"])).toEqual({ add: [], remove: [] });
  });

  it("drops an entry for a group that was switched off", () => {
    expect(planGrokMcpSync(new Set(["mulmoterminal-render", "mulmoterminal-media"]), ["render"])).toEqual({
      add: [],
      remove: ["mulmoterminal-media"],
    });
  });

  it("clears everything for a directory with no groups", () => {
    expect(planGrokMcpSync(new Set(["mulmoterminal-render"]), [])).toEqual({ add: [], remove: ["mulmoterminal-render"] });
  });

  // An id we shipped once and no longer write. It is still ours to clean up, or it outlives the
  // code that made it — the same rule the antigravity path follows.
  it("removes a legacy id of ours", () => {
    expect(planGrokMcpSync(new Set(["mulmoterminal-gui"]), ["render"])).toEqual({
      add: ["mulmoterminal-render"],
      remove: ["mulmoterminal-gui"],
    });
  });
});

describe("syncGrokMcpConfig", () => {
  // A config that cannot be read says nothing about what is registered, so nothing is added or
  // removed: no `grok mcp` runs at all (#4048).
  it("runs nothing when the config is not a regular file", () => {
    const cwd = withConfig(null);
    mkdirSync(grokMcpConfigFile(cwd), { recursive: true });
    const bin = vi.spyOn(grokAdapter, "bin").mockReturnValue(path.join(cwd, "no-such-grok"));
    try {
      syncGrokMcpConfig(cwd, ["render"]);
      expect(bin).not.toHaveBeenCalled();
    } finally {
      bin.mockRestore();
    }
  });

  // `grok mcp` follows links when it writes, so a committed `.grok` link would land in a file of the
  // user's own elsewhere.
  it.skipIf(process.platform === "win32")("runs nothing when .grok is a link", () => {
    const cwd = withConfig(null);
    const elsewhere = path.join(cwd, "elsewhere");
    mkdirSync(elsewhere);
    symlinkSync(elsewhere, path.join(cwd, ".grok"));
    const bin = vi.spyOn(grokAdapter, "bin").mockReturnValue(path.join(cwd, "no-such-grok"));
    try {
      syncGrokMcpConfig(cwd, ["render"]);
      expect(bin).not.toHaveBeenCalled();
    } finally {
      bin.mockRestore();
    }
  });

  it("runs grok when the config is absent and a group is wanted", () => {
    const cwd = withConfig(null);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const bin = vi.spyOn(grokAdapter, "bin").mockReturnValue(path.join(cwd, "no-such-grok"));
    try {
      syncGrokMcpConfig(cwd, ["render"]);
      expect(bin).toHaveBeenCalled();
    } finally {
      bin.mockRestore();
      warn.mockRestore();
    }
  });
});
