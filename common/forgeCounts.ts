import { isRecord } from "./isRecord.js";

/** A repository's open issues and open pull requests (merge requests on GitLab), as counted by its forge. */
export interface ForgeCounts {
  issues: number;
  pullRequests: number;
}

const isCount = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value >= 0;

export const isForgeCounts = (value: unknown): value is ForgeCounts => isRecord(value) && isCount(value.issues) && isCount(value.pullRequests);
