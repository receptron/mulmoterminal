import { shallowRef } from "vue";
import { isConfigSaveRefusal, type ConfigSaveRefusal } from "../../common/configSaveRefusal";
import { isRecord } from "../../common/isRecord";
import { isRequestTimeout } from "../utils/requestTimeout";

export type ConfigSaveReason =
  | { kind: ConfigSaveRefusal; backup: string | null }
  | { kind: "rejected"; detail: string }
  | { kind: "unreachable" }
  | { kind: "noAnswer" }
  | { kind: "unclear"; status: number };

/** An answer without the server's own error, such as a proxy's, does not prove that nothing was saved. */
export function reasonOfRefusal(status: number, body: unknown): ConfigSaveReason {
  const answer = isRecord(body) ? body : {};
  if (isConfigSaveRefusal(answer.code)) return { kind: answer.code, backup: typeof answer.backup === "string" ? answer.backup : null };
  return typeof answer.error === "string" && answer.error ? { kind: "rejected", detail: answer.error } : { kind: "unclear", status };
}

/** For a request that threw. `status`: of an answer that had begun and could not be read. */
export function reasonOfThrow(err: unknown, status: number | null): ConfigSaveReason {
  if (isRequestTimeout(err)) return { kind: "noAnswer" };
  return status === null ? { kind: "unreachable" } : { kind: "unclear", status };
}

const failure = shallowRef<{ at: number; field: string; reason: ConfigSaveReason } | null>(null);
let failures = 0;

/** The last save that failed, until a later one is taken. */
export const configSaveFailure = failure;

/** Take when the user asks for a save, hand back to `noteConfigSaved`. */
export const configSaveMark = (): number => failures;

export function noteConfigSaveFailed(field: string, reason: ConfigSaveReason): void {
  failures += 1;
  failure.value = { at: failures, field, reason };
}

/** A save asked for before the failure says nothing about it, so it leaves the explanation up — unless
 *  it is a later value of the same field that carries the refused edit too (`supersedes`). */
export function noteConfigSaved(mark: number, supersedes: string | null = null): void {
  if (failure.value && (failure.value.at <= mark || failure.value.field === supersedes)) failure.value = null;
}

export function forgetConfigSaveFailure(): void {
  failure.value = null;
}
