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

/** One editable copy of a value that is saved whole. Each save of it holds every edit made to that copy
 *  before, refused ones included, so a later one settles an earlier. A copy started over is a new draft. */
export interface SaveDraft {
  takenUpTo: number;
}
export const newSaveDraft = (): SaveDraft => ({ takenUpTo: 0 });

let publishing: SaveDraft | null = null;
export const draftBeingPublished = (): SaveDraft | null => publishing;

/** Marks the saves `publish` starts as the draft's. They start synchronously, however many components
 *  the event passes through on the way. */
export function publishDraft(draft: SaveDraft, publish: () => void): void {
  publishing = draft;
  try {
    publish();
  } finally {
    publishing = null;
  }
}

/** One save as the user asked for it. `askedAt` is a `configSaveTicket()` taken at that moment. */
export interface ConfigSaveRequest {
  askedAt: number;
  draft: SaveDraft | null;
}

const failure = shallowRef<{ at: number; request: ConfigSaveRequest; reason: ConfigSaveReason } | null>(null);
let clock = 0;

/** The last save that failed, until a later one is taken. */
export const configSaveFailure = failure;

/** Orders requests and failures: a larger one happened later. */
export const configSaveTicket = (): number => ++clock;

const settledByDraft = ({ askedAt, draft }: ConfigSaveRequest): boolean => draft !== null && draft.takenUpTo > askedAt;

export function noteConfigSaveFailed(request: ConfigSaveRequest, reason: ConfigSaveReason): void {
  if (!settledByDraft(request)) failure.value = { at: configSaveTicket(), request, reason };
}

/** A save asked for before the failure says nothing about it, so it leaves the explanation up — unless
 *  it is a later one of the same draft. */
export function noteConfigSaved({ askedAt, draft }: ConfigSaveRequest): void {
  if (draft) draft.takenUpTo = Math.max(draft.takenUpTo, askedAt);
  if (failure.value && (askedAt > failure.value.at || settledByDraft(failure.value.request))) failure.value = null;
}

export function forgetConfigSaveFailure(): void {
  failure.value = null;
}
