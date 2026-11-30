// Which installed (runtime) plugins get to offer their tool. MulmoClaude's rule, so one ledger
// behaves the same in both apps: a tool this app ships always keeps its name, and between two
// installed plugins claiming one name the first in the ledger wins.

export type RuntimeToolRejection = "shipped" | "installed-earlier";

export interface RuntimeToolAdmission<T> {
  admitted: T[];
  rejected: { plugin: T; toolName: string; reason: RuntimeToolRejection }[];
}

export function admitRuntimeTools<T>(installed: readonly T[], toolNameOf: (plugin: T) => string, shippedNames: Iterable<string>): RuntimeToolAdmission<T> {
  const shipped = new Set(shippedNames);
  const taken = new Set<string>();
  return installed.reduce<RuntimeToolAdmission<T>>(
    (result, plugin) => {
      const toolName = toolNameOf(plugin);
      if (shipped.has(toolName)) return { ...result, rejected: [...result.rejected, { plugin, toolName, reason: "shipped" }] };
      if (taken.has(toolName)) return { ...result, rejected: [...result.rejected, { plugin, toolName, reason: "installed-earlier" }] };
      taken.add(toolName);
      return { ...result, admitted: [...result.admitted, plugin] };
    },
    { admitted: [], rejected: [] },
  );
}
