import { isRecord } from "./isRecord.js";

/** The project a directory belongs to. `key` is equal exactly when two directories hold the same one. */
export interface ProjectRepo {
  key: string;
  /** Whole: `owner/repo`, or a path for a directory with no remote. */
  name: string;
}

export const DIR_PROJECT_ROUTE = "/api/dir-project";

export const isProjectRepo = (value: unknown): value is ProjectRepo => isRecord(value) && typeof value.key === "string" && typeof value.name === "string";
