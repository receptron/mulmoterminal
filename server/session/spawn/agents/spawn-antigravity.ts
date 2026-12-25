// Starting an Antigravity (`agy`) session in a PTY. Like codex, agy mints its conversation id
// itself; what lets a later cold reconnect resume it is learning that id. Where the directory's hooks
// run, the session's first hook names it (antigravity-hook-binding.ts); the watcher here runs only
// where they do not.
import { antigravityMayAskTrust } from "../../../agents/antigravity/antigravity-trust.js";
import { antigravityAdapter } from "../../../agents/antigravity/antigravity.js";
import { buildAntigravityArgs } from "../../../agents/antigravity/antigravity-args.js";
import { syncAntigravityHooks } from "../../../agents/antigravity/antigravity-hooks-file.js";
import { syncAntigravityMcpConfig } from "../../../agents/antigravity/antigravity-mcp.js";
import { syncAntigravitySkillsConfig } from "../../../agents/antigravity/antigravity-skills.js";
import { antigravityBrainRoot, snapshotAntigravitySessions, watchForAntigravitySession } from "../../../agents/antigravity/antigravity-session.js";
import { startDirectoryMcpPty, syncDirectoryMcpForSpawn, type SpawnDirectoryMcpPty } from "../setup/spawn-directory-mcp.js";
import { lookAgainLater, mayGuessFor, mayLookFor, mayRecordFor } from "../../conversation-look.js";
import { wireAgentPtyRelay } from "../../pty/pty-relay.js";
import { seedPromptArgument, withSettingsCleanup } from "../../session-settings.js";
import { leavesAttributionToHooks, survivorStaysUnchecked } from "../../../agents/antigravity/antigravity-attribution.js";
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
  refreshUserScheduledSessionsSync,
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

// For a session that already has a mapping and is not resumed explicitly: a tmux survivor ignores the
// argv, and a pane that is gone by the time tmux creates-or-attaches (at either check) starts agy on
// it. Either way the session runs this conversation, so it is what the spawn confirms. Not recorded
// as a resume, so a successful reattach does not rewrite the mapping's cwd.
function mappedConversationFallback(sessionId: string): string | null {
  return antigravityConversations.get(sessionId)?.conversationId ?? null;
}

interface SpawnAttribution {
  scheduledOrUnknown: boolean;
}

// What a spawn already knows about its conversation, written to the live structures the hook binder
// reads. Both are set or cleared on EVERY spawn: a pty can be dropped without a reap (a tmux client
// dying with its pane alive), so an id may come back carrying its predecessor's state. `opened` is
// the conversation the argv names, which a reattached agy is already running too.
function settleSpawnAttribution(sessionId: string, reattached: boolean, opened: string | null): SpawnAttribution {
  // Claimed too, so a fallback watcher already waiting elsewhere cannot record it for its own cell.
  if (opened) antigravityConfirmedConversations.set(sessionId, opened);
  else antigravityConfirmedConversations.delete(sessionId);
  if (opened) claimedAntigravityConversations.add(opened);
  // One answer, read now from disk (another server on this home may have marked a run since boot),
  // shared by the hook gate and the watcher so they cannot disagree.
  const scheduledOrUnknown = !opened && (!refreshUserScheduledSessionsSync() || isUserScheduledSession(sessionId));
  if (survivorStaysUnchecked(reattached, Boolean(opened), scheduledOrUnknown)) antigravityUncheckedSurvivors.add(sessionId);
  else antigravityUncheckedSurvivors.delete(sessionId);
  return { scheduledOrUnknown };
}

export function createAntigravitySpawner(deps: SpawnDeps) {
  // Only where hooks are not expected to run (Windows; a hooks file agy would reject): there nothing
  // else names the conversation. Bound to the terminal it was started in (conversation-look.ts), since a
  // reconnect can reuse the session id, and stopped by the session's own hook, since a file repaired after the spawn is read
  // by agy on its next turn. A watcher only starts for an unmapped session, so a mapping appearing
  // (another server sharing this home recorded one, read in by a refresh) also stops it.
  function captureAntigravityConversation(sessionId: string, entry: PtyEntry, root: string, before: ReadonlySet<string>, cwd: string): void {
    const isNamed = () => antigravityConfirmedConversations.has(sessionId) || antigravityConversations.has(sessionId);
    const goesOn = () => !isNamed() && mayLookFor(sessionId, entry) && mayGuessFor(sessionId, entry, "every directory");
    watchForAntigravitySession(root, before, { claimed: claimedAntigravityConversations, isCancelled: () => !goesOn() })
      .then((id) => {
        if (!id) return;
        if (!goesOn() || !mayRecordFor(sessionId, entry)) {
          releaseUnconfirmedAntigravityClaim(id, sessionId);
          lookAgainLater(goesOn, () => captureAntigravityConversation(sessionId, entry, root, before, cwd));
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

    const opened = resumeConversationId ?? mappedConversationFallback(sessionId);
    const args = buildAntigravityArgs({
      resume: opened,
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
        asksFirst: antigravityMayAskTrust(cwd),
      }),
    );

    const { scheduledOrUnknown } = settleSpawnAttribution(sessionId, reattached, opened);
    if (resumeConversationId) {
      // Recorded on resume too, not just on the spawn that discovered it: a session resumed by the
      // conversation id itself carries no mapping yet, and one whose cell moved needs the new cwd.
      rememberAntigravityConversation(sessionId, resumeConversationId, cwd);
    }
    if (leavesAttributionToHooks(hooksReady, Boolean(resumeConversationId), opened !== null, scheduledOrUnknown) === "watcher") {
      captureAntigravityConversation(sessionId, entry, root, before, cwd);
    }

    wireAgentPtyRelay(entry, sessionId, spawnedAtMs, deps);
    return entry;
  };

  return { spawnAntigravityPty };
}
