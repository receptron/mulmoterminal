import { computed, shallowRef } from "vue";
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

/** Whether the server may have made the save all the same: the answer that would say so did not arrive. */
export const mayBeSaved = ({ kind }: ConfigSaveReason): boolean => kind === "unreachable" || kind === "noAnswer" || kind === "unclear";

/** One editable copy of a value that is saved whole. Each save of it holds every edit made to that copy
 *  before, refused ones included, so a later one settles an earlier. A copy started over is a new draft. */
export interface SaveDraft {
  takenUpTo: number;
}
export const newSaveDraft = (): SaveDraft => ({ takenUpTo: 0 });

/** One save as the user asked for it. `askedAt` is a `configSaveTicket()` taken at that moment. */
export interface ConfigSaveRequest {
  askedAt: number;
  draft: SaveDraft | null;
}

// Newest last, and one per draft: a failure of one list says nothing about another's.
const failures = shallowRef<{ at: number; request: ConfigSaveRequest; reason: ConfigSaveReason }[]>([]);
let clock = 0;

/** The last save that failed and is not settled by a later one. */
export const configSaveFailure = computed(() => failures.value.at(-1) ?? null);
export const configSaveFailedSince = (ticket: number): boolean => failures.value.some(({ at }) => at > ticket);

/** Orders requests and failures: a larger one happened later. */
export const configSaveTicket = (): number => ++clock;

const settledByDraft = ({ askedAt, draft }: ConfigSaveRequest): boolean => draft !== null && draft.takenUpTo > askedAt;

export function noteConfigSaveFailed(request: ConfigSaveRequest, reason: ConfigSaveReason): void {
  if (settledByDraft(request)) return;
  const others = failures.value.filter((failure) => failure.request.draft !== request.draft);
  failures.value = [...others, { at: configSaveTicket(), request, reason }];
}

/** A save asked for before the failure says nothing about it, so it leaves the explanation up — unless
 *  it is a later one of the same draft. */
export function noteConfigSaved({ askedAt, draft }: ConfigSaveRequest): void {
  if (draft) draft.takenUpTo = Math.max(draft.takenUpTo, askedAt);
  failures.value = failures.value.filter(({ at, request }) => askedAt <= at && !settledByDraft(request));
}

export function forgetConfigSaveFailure(): void {
  failures.value = [];
}
