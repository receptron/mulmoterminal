// Starting an Antigravity (`agy`) session in a PTY. Like codex, agy mints its conversation id
// itself; what lets a later cold reconnect resume it is learning that id. Where the directory's hooks
// run, the session's first hook names it (antigravity-hook-binding.ts); the watcher here runs only
// where they do not.
import { antigravityAdapter } from "../../../agents/antigravity/antigravity.js";
import { buildAntigravityArgs } from "../../../agents/antigravity/antigravity-args.js";
import { syncAntigravityHooks } from "../../../agents/antigravity/antigravity-hooks-file.js";
import { syncAntigravityMcpConfig } from "../../../agents/antigravity/antigravity-mcp.js";
import { syncAntigravitySkillsConfig } from "../../../agents/antigravity/antigravity-skills.js";
import { antigravityBrainRoot, snapshotAntigravitySessions, watchForAntigravitySession } from "../../../agents/antigravity/antigravity-session.js";
import { startDirectoryMcpPty, syncDirectoryMcpForSpawn, type SpawnDirectoryMcpPty } from "../setup/spawn-directory-mcp.js";
import { wireAgentPtyRelay } from "../../pty/pty-relay.js";
import { seedPromptArgument, withSettingsCleanup } from "../../session-settings.js";
import { leavesAttributionToHooks } from "../../../agents/antigravity/antigravity-attribution.js";
import { inspectAntigravityConfig } from "../../../agents/antigravity/antigravity-config-file.js";
import { antigravityHooksFile } from "../../../agents/antigravity/antigravity-hooks-file.js";
import { antigravityHooksReadiness } from "../../../agents/antigravity/antigravity-hooks-ready.js";
import { symlinkFreeWriteTarget } from "../../../infra/fs/symlink-guard.js";
import {
  antigravityConfirmedConversations,
  antigravityConversations,
  antigravityUncheckedSurvivors,
  claimedAntigravityConversations,
  isUserScheduledSession,
  ptys,
  refreshUserScheduledSessions,
  rememberAntigravityConversation,
} from "../../registry.js";
import { releaseUnconfirmedAntigravityClaim } from "./antigravity-hook-binding.js";
import type { PtyEntry } from "../../types.js";
import type { SpawnDeps } from "../spawn-deps.js";

// A seed this agent takes as an ARGUMENT cannot carry a newline on Windows, so it may travel in a
// file with the command line naming it instead (#1518, session-settings.ts). Null stays null — the
// builder then places no seed at all.
const seedFor = (sessionId: string, prompt: string | null): string | null => (prompt === null ? null : seedPromptArgument(sessionId, prompt));

/** Whether agy will run our turn hooks in this directory, which is what names the conversation. */
function hooksReadyIn(cwd: string): boolean {
  const file = antigravityHooksFile(cwd);
  return antigravityHooksReadiness(symlinkFreeWriteTarget(file) ? inspectAntigravityConfig(file) : null, process.platform).ok;
}

// A survivor of a restart has no completion hook, so whether it is a scheduled run is only in the log
// on disk; its hooks wait on the answer (antigravityUncheckedSurvivors) and keep waiting if it is one,
// or if the log cannot be read.
function checkSurvivorIsNotScheduled(sessionId: string, entry: PtyEntry): void {
  antigravityUncheckedSurvivors.add(sessionId);
  void refreshUserScheduledSessions().then((readable) => {
    if (ptys.get(sessionId) !== entry || !readable || isUserScheduledSession(sessionId)) return;
    antigravityUncheckedSurvivors.delete(sessionId);
  });
}

export function createAntigravitySpawner(deps: SpawnDeps) {
  // Only where hooks are not expected to run (Windows; a hooks file agy would reject): there nothing
  // else names the conversation. Bound to the pty it was started for, since a reconnect can reuse the
  // session id, and stopped by the session's own hook, since a file repaired after the spawn is read
  // by agy on its next turn. Not for a scheduled run: its seed is not kept past the run, so a
  // directory found by timing could be any chat's (the log on disk, which another server may write).
  async function captureAntigravityConversation(sessionId: string, entry: PtyEntry, root: string, before: ReadonlySet<string>, cwd: string): Promise<void> {
    const isCancelled = () => ptys.get(sessionId) !== entry || antigravityConfirmedConversations.has(sessionId);
    const readable = await refreshUserScheduledSessions();
    if (!readable || isUserScheduledSession(sessionId) || isCancelled()) return;
    watchForAntigravitySession(root, before, { claimed: claimedAntigravityConversations, isCancelled })
      .then((id) => {
        if (!id) return;
        if (isCancelled()) {
          releaseUnconfirmedAntigravityClaim(id, sessionId);
          return;
        }
        claimedAntigravityConversations.add(id);
        rememberAntigravityConversation(sessionId, id, cwd);
        // The cell is holding a header badge answered before this id existed — agy names its model
        // in the transcript this mapping points at, and until now there was no transcript to point
        // at. Without hooks nothing moves the cell's activity, so this push is its refresh.
        deps.publishActivity(sessionId);
        console.log(`[pty] captured antigravity conversation ${id} for session ${sessionId}`);
      })
      .catch(() => {});
  }

  const spawnAntigravityPty: SpawnDirectoryMcpPty = (sessionId, ws, resumeConversationId, cwd, options) => {
    const { mcpGroups, initialPrompt = null } = options;
    // agy reads its MCP servers from `.agents/mcp_config.json` in the directory rather than from a
    // flag, so that file is brought in line with the groups on the way past: a directory whose
    // switches were flipped before this shipped — or with the `claude mcp` CLI directly — needs no
    // second action to work (#1443).
    syncDirectoryMcpForSpawn(sessionId, cwd, mcpGroups, syncAntigravityMcpConfig);
    // Skills reach agy the same file-in-the-directory way (`.agents/skills.json`) — it cannot
    // read `.claude/skills` on its own, unlike every other agent hosted here. The entries point
    // at the live skill roots, so this is registration, not a mirror to keep fresh.
    syncAntigravitySkillsConfig(cwd);
    // The turn hooks that drive the working dot and the finished sound live in the same directory
    // (`.agents/hooks.json`). Not on Windows: the hook command is an `sh` line.
    if (process.platform !== "win32") syncAntigravityHooks(cwd);
    const hooksReady = hooksReadyIn(cwd);
    // Snapshotted between the sync and the spawn: the capture below tells agy's new conversation
    // from the ones already on disk by the difference, so it must be the world agy is about to find.
    const root = antigravityBrainRoot();
    const before = snapshotAntigravitySessions(root);

    const args = buildAntigravityArgs({
      resume: resumeConversationId,
      model: deps.antigravityModel,
      skipPermissions: true,
      initialPrompt: seedFor(sessionId, initialPrompt),
    });
    // The seed file may already be on disk (seedFor above), and a spawn that throws never reaches
    // reap() — where the cleanup normally happens. Same guarantee spawn-claude takes for its
    // settings file (#579, #1518).
    const { entry, spawnedAtMs, reattached } = withSettingsCleanup(sessionId, () =>
      startDirectoryMcpPty({
        sessionId,
        ws,
        cwd,
        agent: "antigravity",
        bin: deps.antigravityBin,
        binEnvVar: antigravityAdapter.binEnvVar,
        args,
        resumeConversationId,
      }),
    );

    // A tmux reattach is the same agy still running, so a conversation already mapped to the session
    // is still its own; a fresh discovery could only find another session's.
    const known = reattached ? antigravityConversations.get(sessionId)?.conversationId : undefined;
    const confirmed = resumeConversationId ?? known;
    if (confirmed) antigravityConfirmedConversations.set(sessionId, confirmed);
    if (reattached && !confirmed) checkSurvivorIsNotScheduled(sessionId, entry);
    if (resumeConversationId) {
      // Recorded on resume too, not just on the spawn that discovered it: a session resumed by the
      // conversation id itself carries no mapping yet, and one whose cell moved needs the new cwd.
      rememberAntigravityConversation(sessionId, resumeConversationId, cwd);
    }
    if (leavesAttributionToHooks(hooksReady, Boolean(resumeConversationId), known !== undefined) === "watcher") {
      void captureAntigravityConversation(sessionId, entry, root, before, cwd);
    }

    wireAgentPtyRelay(entry, sessionId, spawnedAtMs, deps);
    return entry;
  };

  return { spawnAntigravityPty };
}
