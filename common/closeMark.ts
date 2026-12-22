import { isRecord } from "./isRecord.js";

/** One of the closes a server made (#4216). The count starts again with each server, so two are compared only within one. */
export interface CloseMark {
  server: string;
  count: number;
}

export const isCloseMark = (value: unknown): value is CloseMark => isRecord(value) && typeof value.server === "string" && typeof value.count === "number";

/** Whether `mark` came after `than`, as far as one server's counts can say. */
export const isLaterClose = (mark: CloseMark, than: CloseMark): boolean => mark.server === than.server && mark.count > than.count;
