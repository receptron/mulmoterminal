// The bodies the installed-plugin routes accept. A source is what a person types (an npm name or
// github:owner/repo#tag), so it is bounded and trimmed here; whether it names anything is core's call.
import { isRecord } from "../../common/isRecord.js";

const MAX_SOURCE_LENGTH = 300;
const MAX_TGZ_LENGTH = 300;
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

export const planRequest = (body: unknown): Parsed<{ source: string }> => {
  const source = boundedString(body, "source", MAX_SOURCE_LENGTH);
  return source.ok ? { ok: true, value: { source: source.value } } : source;
};

export function installRequest(body: unknown): Parsed<{ source: string; tgz: string }> {
  const source = boundedString(body, "source", MAX_SOURCE_LENGTH);
  if (!source.ok) return source;
  const tgz = boundedString(body, "tgz", MAX_TGZ_LENGTH);
  return tgz.ok ? { ok: true, value: { source: source.value, tgz: tgz.value } } : tgz;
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
