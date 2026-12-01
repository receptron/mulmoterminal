// The bodies the installed-plugin routes accept. A source is what a person types (an npm name or
// github:owner/repo#tag), so it is bounded and trimmed here; whether it names anything is core's call.
// A `file:` source is refused here (#3721): it would let a page read any path on this machine, and
// core's error names the path and why it failed, which tells the page whether a file exists. Local
// package files go through `mulmoterminal plugin add`.
import { isInstallPlanView, type InstallPlanView } from "../../common/installedPlugins.js";
import { isRecord } from "../../common/isRecord.js";

const MAX_SOURCE_LENGTH = 300;
const MAX_NAME_LENGTH = 214;

export type Parsed<T> = { ok: true; value: T } | { ok: false; error: string };

function boundedString(body: unknown, field: string, max: number): Parsed<string> {
  const value = isRecord(body) ? body[field] : undefined;
  if (typeof value !== "string") return { ok: false, error: `${field} is required` };
  const trimmed = value.trim();
  if (trimmed === "") return { ok: false, error: `${field} is required` };
  if (trimmed.length > max) return { ok: false, error: `${field} is longer than ${max} characters` };
  return { ok: true, value: trimmed };
}

const FILE_SOURCE = /^file:/i;
export const FILE_SOURCE_REFUSED = "a package file on disk is installed from the terminal: mulmoterminal plugin add <path>.tgz";

function installSource(body: unknown): Parsed<string> {
  const source = boundedString(body, "source", MAX_SOURCE_LENGTH);
  if (source.ok && FILE_SOURCE.test(source.value)) return { ok: false, error: FILE_SOURCE_REFUSED };
  return source;
}

export const planRequest = (body: unknown): Parsed<{ source: string }> => {
  const source = installSource(body);
  return source.ok ? { ok: true, value: { source: source.value } } : source;
};

export interface InstallRequest {
  source: string;
  /** The plan the page showed at Check, whole. Install proceeds only if core computes the same one. */
  plan: InstallPlanView;
}

export function installRequest(body: unknown): Parsed<InstallRequest> {
  const source = installSource(body);
  if (!source.ok) return source;
  const plan = isRecord(body) ? body.plan : undefined;
  if (!isInstallPlanView(plan)) return { ok: false, error: "plan is required: the plan Check returned" };
  return { ok: true, value: { source: source.value, plan } };
}

export const uninstallRequest = (body: unknown): Parsed<{ name: string }> => {
  const name = boundedString(body, "name", MAX_NAME_LENGTH);
  return name.ok ? { ok: true, value: { name: name.value } } : name;
};

/** One install or uninstall at a time: core writes the shared ledger whole, so a second writer
 *  started before the first finished would put back what the first removed. */
export function createLedgerLock(): { acquire: () => boolean; release: () => void } {
  let held = false;
  return {
    acquire: () => {
      if (held) return false;
      held = true;
      return true;
    },
    release: () => {
      held = false;
    },
  };
}
