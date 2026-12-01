// The wire between Settings → Installed plugins and server/routes/runtime-plugin-install-routes.ts:
// the route paths and the shapes both sides decide from (#3642, PR3).
import { isRecord } from "./isRecord.js";

/** Published after the server reads the installed-plugin ledger again (#3714): `{ tools: string[] }`. */
export const INSTALLED_PLUGINS_CHANGED_CHANNEL = "installed-plugins:changed";

export const INSTALLED_PLUGIN_ROUTES = {
  ledger: "/api/plugins/runtime/ledger",
  plan: "/api/plugins/runtime/install/plan",
  install: "/api/plugins/runtime/install",
  uninstall: "/api/plugins/runtime/uninstall",
} as const;

/** One ledger entry, with the tool it offers when it loaded at start — null when it did not, or
 *  when it was installed or changed since. */
export interface InstalledPluginRow {
  name: string;
  version: string;
  source: string | null;
  installedAt: string;
  toolName: string | null;
}

export interface InstalledPluginList {
  ledgerPath: string;
  plugins: InstalledPluginRow[];
}

/** The installed entry a plan would replace — every field of it, so it can be told apart from any other. */
export interface ReplacedEntryView {
  version: string;
  source: string | null;
  tgz: string;
  installedAt: string;
}

/** What an install would do, shown before the user says yes. Install sends the WHOLE plan back and
 *  is refused unless the plan computed then is equal in every field: listing the fields that must
 *  match was tried first, and each round found one more that mattered (the bytes, what is replaced,
 *  the source recorded). */
export interface InstallPlanView {
  name: string;
  version: string;
  source: string;
  tgz: string;
  replaces: ReplacedEntryView | null;
}

const isStringOrNull = (value: unknown): value is string | null => value === null || typeof value === "string";

export const isInstalledPluginRow = (value: unknown): value is InstalledPluginRow =>
  isRecord(value) &&
  typeof value.name === "string" &&
  typeof value.version === "string" &&
  isStringOrNull(value.source) &&
  typeof value.installedAt === "string" &&
  isStringOrNull(value.toolName);

const isReplaced = (value: unknown): value is InstallPlanView["replaces"] =>
  value === null ||
  (isRecord(value) &&
    typeof value.version === "string" &&
    isStringOrNull(value.source) &&
    typeof value.tgz === "string" &&
    typeof value.installedAt === "string");

export const isInstallPlanView = (value: unknown): value is InstallPlanView =>
  isRecord(value) &&
  typeof value.name === "string" &&
  typeof value.version === "string" &&
  typeof value.source === "string" &&
  typeof value.tgz === "string" &&
  isReplaced(value.replaces);

const sameReplaced = (a: ReplacedEntryView | null, b: ReplacedEntryView | null): boolean =>
  a === null || b === null ? a === b : a.version === b.version && a.source === b.source && a.tgz === b.tgz && a.installedAt === b.installedAt;

/** Every field equal. Fields are named here rather than compared by serialising, so a field added to
 *  the type without being added here is a mismatch nobody notices — which `samePlanView`'s spec pins. */
export const samePlanView = (a: InstallPlanView, b: InstallPlanView): boolean =>
  a.name === b.name && a.version === b.version && a.source === b.source && a.tgz === b.tgz && sameReplaced(a.replaces, b.replaces);
