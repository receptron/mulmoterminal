import { isRecord } from "./isRecord.js";

/** A repository's open issues and open pull requests (merge requests on GitLab), as counted by its forge. */
export interface ForgeCounts {
  issues: number;
  pullRequests: number;
}

/** How old the counts a page shows may get before it asks again. The server's cache must expire sooner. */
export const FORGE_COUNTS_POLL_MS = 5 * 60_000;

const isCount = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value >= 0;

export const isForgeCounts = (value: unknown): value is ForgeCounts => isRecord(value) && isCount(value.issues) && isCount(value.pullRequests);
