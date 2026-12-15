// Starting an Antigravity (`agy`) session in a PTY. Like codex, agy mints its conversation id
// itself; what lets a later cold reconnect resume it is learning that id. The session's own hooks
// name it (antigravity-hook-binding.ts); the watcher here is the fallback when they do not.
import { antigravityAdapter } from "../../../agents/antigravity/antigravity.js";
import { buildAntigravityArgs } from "../../../agents/antigravity/antigravity-args.js";
import { syncAntigravityHooks } from "../../../agents/antigravity/antigravity-hooks-file.js";
import { syncAntigravityMcpConfig } from "../../../agents/antigravity/antigravity-mcp.js";
import { syncAntigravitySkillsConfig } from "../../../agents/antigravity/antigravity-skills.js";
import { antigravityBrainRoot, snapshotAntigravitySessions, watchForAntigravitySession } from "../../../agents/antigravity/antigravity-session.js";
import { startDirectoryMcpPty, syncDirectoryMcpForSpawn, type SpawnDirectoryMcpPty } from "../setup/spawn-directory-mcp.js";
import { wireAgentPtyRelay } from "../../pty/pty-relay.js";
import { seedPromptArgument, withSettingsCleanup } from "../../session-settings.js";
import { watchedConversationOutcome } from "../../../agents/antigravity/antigravity-attribution.js";
import { antigravityHookConversations, claimedAntigravityConversations, ptys, rememberAntigravityConversation } from "../../registry.js";
import type { SpawnDeps } from "../spawn-deps.js";

// A seed this agent takes as an ARGUMENT cannot carry a newline on Windows, so it may travel in a
// file with the command line naming it instead (#1518, session-settings.ts). Null stays null — the
// builder then places no seed at all.
const seedFor = (sessionId: string, prompt: string | null): string | null => (prompt === null ? null : seedPromptArgument(sessionId, prompt));

// How long the watcher's answer waits for a hook to speak first. The directory and the first hook
// appear together (agy creates the directory at the first prompt), so this only has to outlast a
// loopback curl; a session whose hooks are not loaded pays it once.
export const ANTIGRAVITY_HOOK_GRACE_MS = 3000;

const delay = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** Whether the watcher's answer is still this session's once the hooks had their chance. */
function keepWatchedConversation(sessionId: string, id: string): boolean {
  const outcome = watchedConversationOutcome(sessionId, id, antigravityHookConversations);
  if (outcome === "release") claimedAntigravityConversations.delete(id);
  return outcome === "record";
}

export function createAntigravitySpawner(deps: SpawnDeps, timing: { hookGraceMs: number } = { hookGraceMs: ANTIGRAVITY_HOOK_GRACE_MS }) {
  function captureAntigravityConversation(sessionId: string, root: string, before: ReadonlySet<string>, cwd: string): void {
    // Stops once a hook has mapped the session: from then on the hook is the answer.
    const isCancelled = () => !ptys.has(sessionId) || antigravityHookConversations.has(sessionId);
    watchForAntigravitySession(root, before, { claimed: claimedAntigravityConversations, isCancelled })
      .then(async (id) => {
        if (!id) return;
        await delay(timing.hookGraceMs);
        if (!ptys.has(sessionId) || !keepWatchedConversation(sessionId, id)) return;
        claimedAntigravityConversations.add(id);
        rememberAntigravityConversation(sessionId, id, cwd);
        // The cell is holding a header badge answered before this id existed — agy names its model
        // in the transcript this mapping points at, and until now there was no transcript to point
        // at. Its first working -> idle (the turn hooks) may already have passed, and on Windows,
        // where the hooks are not written, it never comes — that transition is the cell's only
        // other badge refresh. One push, on the one edge where the answer changed.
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
    const { entry, spawnedAtMs } = withSettingsCleanup(sessionId, () =>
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

    if (resumeConversationId) {
      // Recorded on resume too, not just on the spawn that discovered it: a session resumed by the
      // conversation id itself carries no mapping yet, and one whose cell moved needs the new cwd.
      rememberAntigravityConversation(sessionId, resumeConversationId, cwd);
    } else {
      // Only for a FRESH session: on resume the id is already known, and running the watcher could
      // overwrite it with a mis-attributed concurrent conversation.
      captureAntigravityConversation(sessionId, root, before, cwd);
    }

    wireAgentPtyRelay(entry, sessionId, spawnedAtMs, deps);
    return entry;
  };

  return { spawnAntigravityPty };
}
