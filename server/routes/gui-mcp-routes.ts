// Turning a directory's GUI tool groups on and off. Its own module rather than another
// /api/dir-* route: those all READ something about a directory from files we own, while these
// two read and WRITE Claude Code's own MCP config by shelling out to its CLI.
import type { Express } from "express";
import { existingWorkspace, existingWorkspaceFromQuery } from "../config/workspace.js";
import { claudeAdapter } from "../agents/claude/claude.js";
import { TOOL_GROUPS, isToolGroup } from "../../common/toolGroups.js";
import { groupsForDirectoryConfig, registerGuiMcpGroup, unregisterGuiMcpGroup, registeredGuiMcpGroups } from "../infra/process/gui-mcp-registration.js";
import { syncAntigravityMcpConfig } from "../agents/antigravity/antigravity-mcp.js";
import { requestBody } from "./requestBody.js";

export function mountGuiMcpRoutes(app: Express): void {
  // Which GUI tool groups this directory has registered with Claude Code, so the launcher can
  // show the Canvas switch in the right position. Read from Claude Code's config files per
  // request rather than remembered — the user can add or remove one with the CLI behind our
  // back — but WITHOUT shelling out to `claude mcp list`, whose health check made the launcher
  // wait seconds for a switch position that is sitting in a file.
  //
  // Same no-fallback rule as /api/dir-config-detail: this REPORTS ON the directory it was asked
  // about, and answering about the default workspace under another directory's name is worse
  // than answering "unknown".
  app.get("/api/gui-mcp-groups", async (req, res) => {
    const cwd = existingWorkspaceFromQuery(req.query.cwd);
    // Not `[]` for a directory it could not inspect either: the launcher would show every switch off,
    // and mirroring a source folder into a worktree would write that as removals.
    if (!cwd) return res.status(404).json({ error: "unknown directory" });
    // A config that could not be read is not "none". Non-OK for the source folder hides its switches
    // and mirrors nothing; for a worktree target, the source's known positions are all written
    // rather than diffed against a list it does not have (useMcpToolGroups).
    try {
      res.json({ groups: await registeredGuiMcpGroups(cwd, TOOL_GROUPS) });
    } catch (err) {
      console.warn(`[gui-mcp] could not read the tool groups registered for ${cwd}: ${err instanceof Error ? err.message : String(err)}`);
      res.status(503).json({ error: "could not read this folder's tool-group registrations" });
    }
  });

  // Turn a group on or off for this directory. Writes through `claude mcp` into LOCAL scope —
  // the user's own file, keyed by the directory — so MulmoTerminal stores nothing of its own
  // and `claude mcp list` stays the one place the registration can be seen.
  //
  // It takes effect on the cell's NEXT start: the tools are handed to claude when the session
  // spawns, so a session already running keeps whatever it was given.
  //
  // agy cannot be handed anything at spawn — it reads its servers from `.agents/mcp_config.json`
  // in the directory — so that file is rewritten from the registry the switch just changed. One
  // switch, every agent, and still only one place that RECORDS the answer.
  app.post("/api/gui-mcp-groups", async (req, res) => {
    const body = requestBody(req.body);
    const cwd = existingWorkspace(typeof body.cwd === "string" ? body.cwd : null);
    const { group, enabled } = body;
    if (!cwd) return res.status(400).json({ ok: false, message: "unknown directory" });
    if (!isToolGroup(group)) return res.status(400).json({ ok: false, message: `unknown tool group: ${group}` });
    // Checked rather than coerced: this writes to the user's Claude Code config, and a missing
    // or misspelled field arriving as falsy would silently REMOVE a registration the caller
    // meant to add.
    if (typeof enabled !== "boolean") return res.status(400).json({ ok: false, message: "enabled must be a boolean" });
    const result = await (enabled ? registerGuiMcpGroup(claudeAdapter.bin(), cwd, group) : unregisterGuiMcpGroup(claudeAdapter.bin(), cwd, group));
    if (result.ok) {
      const groups = await groupsForDirectoryConfig(cwd);
      if (groups !== null) syncAntigravityMcpConfig(cwd, groups);
    }
    res.json(result);
  });
}
