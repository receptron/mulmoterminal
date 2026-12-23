import { shallowRef } from "vue";
import { CONFIG_SAVE_REFUSAL_STATUS, CONFIG_VALUE_REJECTED_STATUS, isConfigSaveRefusal, type ConfigSaveRefusal } from "../../common/configSaveRefusal";
import { isRecord } from "../../common/isRecord";
import { isRequestTimeout } from "../utils/requestTimeout";

export type ConfigSaveReason =
  | { kind: ConfigSaveRefusal; backup: string | null }
  | { kind: "rejected"; detail: string }
  | { kind: "unreachable" }
  | { kind: "noAnswer" }
  | { kind: "unclear"; status: number };

/** Only the two answers this server gives to a save it did not make say so. Any other, such as a
 *  proxy's own error, may follow a save that landed. */
export function reasonOfRefusal(status: number, body: unknown): ConfigSaveReason {
  const answer = isRecord(body) ? body : {};
  if (isConfigSaveRefusal(answer.code) && CONFIG_SAVE_REFUSAL_STATUS[answer.code] === status) {
    return { kind: answer.code, backup: typeof answer.backup === "string" ? answer.backup : null };
  }
  if (status === CONFIG_VALUE_REJECTED_STATUS && typeof answer.error === "string" && answer.error) return { kind: "rejected", detail: answer.error };
  return { kind: "unclear", status };
}

/** For a request that threw. `status`: of an answer that had begun and could not be read. */
export function reasonOfThrow(err: unknown, status: number | null): ConfigSaveReason {
  if (isRequestTimeout(err)) return { kind: "noAnswer" };
  return status === null ? { kind: "unreachable" } : { kind: "unclear", status };
}

/** One save as the user asked for it. */
export interface ConfigSaveRequest {
  field: string;
  /** From `configSaveTicket()`, taken when the user asked. */
  askedAt: number;
  /** The value holds every earlier edit of the field, refused ones included. */
  cumulative: boolean;
}

const failure = shallowRef<{ at: number; request: ConfigSaveRequest; reason: ConfigSaveReason } | null>(null);
const lastCumulativeTaken = new Map<string, number>();
let clock = 0;

/** The last save that failed, until a later one is taken. */
export const configSaveFailure = failure;

/** Orders requests and failures: a larger one happened later. */
export const configSaveTicket = (): number => ++clock;

const carries = (later: ConfigSaveRequest, earlier: ConfigSaveRequest): boolean =>
  later.cumulative && later.field === earlier.field && later.askedAt > earlier.askedAt;

export function noteConfigSaveFailed(request: ConfigSaveRequest, reason: ConfigSaveReason): void {
  const alreadyCarried = request.cumulative && (lastCumulativeTaken.get(request.field) ?? 0) > request.askedAt;
  if (!alreadyCarried) failure.value = { at: configSaveTicket(), request, reason };
}

/** A save asked for before the failure says nothing about it, so it leaves the explanation up — unless
 *  it carries the refused edit. */
export function noteConfigSaved(request: ConfigSaveRequest): void {
  if (request.cumulative) lastCumulativeTaken.set(request.field, Math.max(request.askedAt, lastCumulativeTaken.get(request.field) ?? 0));
  if (failure.value && (request.askedAt > failure.value.at || carries(request, failure.value.request))) failure.value = null;
}

export function forgetConfigSaveFailure(): void {
  failure.value = null;
}
