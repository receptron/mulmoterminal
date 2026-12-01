// What Settings → Installed plugins lists: every ledger entry, with the tool it offers when that
// entry is what the server has loaded. Matched by name AND version, so a plugin updated a moment ago
// reads as not loaded until the server's reload catches up (or when it failed to load).
import type { LedgerEntry } from "@mulmoclaude/core/runtime-plugins";
import type { InstalledPluginRow, InstallPlanView } from "../../../common/installedPlugins.js";

export interface LoadedPluginRef {
  name: string;
  version: string;
  toolName: string;
}

const loadedKey = (name: string, version: string): string => JSON.stringify([name, version]);

export function installedPluginRows(entries: readonly LedgerEntry[], loaded: readonly LoadedPluginRef[]): InstalledPluginRow[] {
  const toolByKey = new Map(loaded.map((plugin) => [loadedKey(plugin.name, plugin.version), plugin.toolName]));
  return entries.map((entry) => ({
    name: entry.name,
    version: entry.version,
    source: entry.source ?? null,
    installedAt: entry.installedAt,
    toolName: toolByKey.get(loadedKey(entry.name, entry.version)) ?? null,
  }));
}

interface PlanLike {
  name: string;
  version: string;
  source: string;
  tgz: string;
  replaces: LedgerEntry | null;
}

/** The plan as the page shows it: the replaced entry cut down to what the page says about it. */
export const planView = (plan: PlanLike): InstallPlanView => ({
  name: plan.name,
  version: plan.version,
  source: plan.source,
  tgz: plan.tgz,
  replaces: plan.replaces
    ? { version: plan.replaces.version, source: plan.replaces.source ?? null, tgz: plan.replaces.tgz, installedAt: plan.replaces.installedAt }
    : null,
});
