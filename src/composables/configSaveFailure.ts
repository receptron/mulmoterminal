import { shallowRef } from "vue";
import { isConfigSaveRefusal, type ConfigSaveRefusal } from "../../common/configSaveRefusal";
import { isRecord } from "../../common/isRecord";
import { isRequestTimeout } from "../utils/requestTimeout";

export type ConfigSaveReason =
  { kind: ConfigSaveRefusal; backup: string | null } | { kind: "unreachable" } | { kind: "noAnswer" } | { kind: "other"; detail: string };

export function reasonOfRefusal(status: number, body: unknown): ConfigSaveReason {
  const answer = isRecord(body) ? body : {};
  if (isConfigSaveRefusal(answer.code)) return { kind: answer.code, backup: typeof answer.backup === "string" ? answer.backup : null };
  return { kind: "other", detail: typeof answer.error === "string" && answer.error ? answer.error : `HTTP ${status}` };
}

/** For a request that threw. `answered`: the server had begun a success answer that could not be read. */
export function reasonOfThrow(err: unknown, answered: boolean): ConfigSaveReason {
  return answered || isRequestTimeout(err) ? { kind: "noAnswer" } : { kind: "unreachable" };
}

const failure = shallowRef<{ at: number; reason: ConfigSaveReason } | null>(null);
let failures = 0;

/** The last save that failed, until a later one is taken. */
export const configSaveFailure = failure;

/** Take when the user asks for a save, hand back to `noteConfigSaved`. */
export const configSaveMark = (): number => failures;

export function noteConfigSaveFailed(reason: ConfigSaveReason): void {
  failures += 1;
  failure.value = { at: failures, reason };
}

/** A save asked for before the failure says nothing about it, so it leaves the explanation up. */
export function noteConfigSaved(mark: number): void {
  if (failure.value && failure.value.at <= mark) failure.value = null;
}

export function forgetConfigSaveFailure(): void {
  failure.value = null;
}
