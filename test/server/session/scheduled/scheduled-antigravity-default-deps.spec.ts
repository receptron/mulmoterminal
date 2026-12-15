// @vitest-environment node
//
// Preparing a scheduled agy run with the dependencies the server really uses, against scratch homes
// and a scratch project: the trust list, the GUI MCP lookup, the directory check and the hooks write
// run for real. A malformed or non-regular hooks file is refused in scheduled-antigravity.spec.ts.
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { defaultScheduledAntigravityDeps } from "../../../../server/session/scheduled/scheduled-sessions-boot.js";
import { prepareScheduledAntigravity } from "../../../../server/session/scheduled/scheduled-antigravity.js";
import { ANTIGRAVITY_HOOK_NAME, ourAntigravityHook } from "../../../../server/agents/antigravity/antigravity-hooks-file.js";

describe.skipIf(process.platform === "win32")("prepareScheduledAntigravity with the default dependencies", () => {
  let root = "";
  let agyHome = "";
  let project = "";

  beforeEach(() => {
    root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "agy-prepare-")));
    agyHome = path.join(root, "agy");
    project = path.join(root, "project");
    const claudeHome = path.join(root, "claude");
    [agyHome, project, claudeHome].forEach((dir) => fs.mkdirSync(dir));
    vi.stubEnv("ANTIGRAVITY_HOME", agyHome);
    vi.stubEnv("CLAUDE_CONFIG_DIR", claudeHome);
    fs.writeFileSync(path.join(project, ".mcp.json"), JSON.stringify({ mcpServers: { "mulmoterminal-render": {} } }));
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    fs.rmSync(root, { recursive: true, force: true });
  });

  const trust = (dirs: string[]) => fs.writeFileSync(path.join(agyHome, "settings.json"), JSON.stringify({ trustedWorkspaces: dirs }));

  it("refuses a project agy does not trust, writing nothing into it", async () => {
    trust([]);
    await expect(prepareScheduledAntigravity(project, defaultScheduledAntigravityDeps)).rejects.toThrow(/agy has not been told to trust/u);
    expect(fs.existsSync(path.join(project, ".agents"))).toBe(false);
  });

  it("answers the project's groups and leaves our hook in its hooks file once agy trusts it", async () => {
    trust([project]);
    await expect(prepareScheduledAntigravity(project, defaultScheduledAntigravityDeps)).resolves.toEqual(["render"]);
    const hooks: unknown = JSON.parse(fs.readFileSync(path.join(project, ".agents", "hooks.json"), "utf8"));
    expect(hooks).toEqual({ [ANTIGRAVITY_HOOK_NAME]: ourAntigravityHook() });
  });

  // The sync will not rewrite a file holding a number JSON.parse rounds, but a hook already in place is
  // still ready: the check only looks.
  it("runs with a current hook in a file it would not rewrite, leaving the file as it is", async () => {
    trust([project]);
    fs.mkdirSync(path.join(project, ".agents"));
    const hooksFile = path.join(project, ".agents", "hooks.json");
    const text = JSON.stringify({ [ANTIGRAVITY_HOOK_NAME]: ourAntigravityHook() }).replace(/^\{/u, '{"other":{"id":9007199254740993},');
    fs.writeFileSync(hooksFile, text);
    await expect(prepareScheduledAntigravity(project, defaultScheduledAntigravityDeps)).resolves.toEqual(["render"]);
    expect(fs.readFileSync(hooksFile, "utf8")).toBe(text);
  });

  // A registration it cannot read says nothing, and the run must not start on a guess.
  it("refuses a project whose registrations cannot be read, writing nothing into it", async () => {
    trust([project]);
    fs.writeFileSync(path.join(project, ".mcp.json"), JSON.stringify({ mcpServers: [] }));
    await expect(prepareScheduledAntigravity(project, defaultScheduledAntigravityDeps)).rejects.toThrow(/not a JSON object/u);
    expect(fs.existsSync(path.join(project, ".agents"))).toBe(false);
  });

  it("refuses a project whose .agents is a link, without reading or writing through it", async () => {
    trust([project]);
    const elsewhere = path.join(root, "elsewhere");
    fs.mkdirSync(elsewhere);
    fs.writeFileSync(path.join(elsewhere, "hooks.json"), JSON.stringify({ [ANTIGRAVITY_HOOK_NAME]: ourAntigravityHook() }));
    fs.symlinkSync(elsewhere, path.join(project, ".agents"));
    await expect(prepareScheduledAntigravity(project, defaultScheduledAntigravityDeps)).rejects.toThrow();
  });

  it("refuses a project that no longer exists, without recreating it", async () => {
    trust([project]);
    fs.rmSync(project, { recursive: true });
    await expect(prepareScheduledAntigravity(project, defaultScheduledAntigravityDeps)).rejects.toThrow("the directory no longer exists");
    expect(fs.existsSync(project)).toBe(false);
  });
});
