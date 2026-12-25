// What the launch form does about a working directory that does not exist (#4354): the `missingDir`
// setting, and the wire of the route that makes the folder.
import { isRecord } from "./isRecord.js";

export const MISSING_DIR_MODES = ["ask", "create", "create-git", "refuse"] as const;
export type MissingDirMode = (typeof MISSING_DIR_MODES)[number];
/** What a person can answer, and what is remembered as the setting. */
export type MissingDirChoice = Exclude<MissingDirMode, "ask">;

export const MISSING_DIR_DEFAULT: MissingDirMode = "ask";

export const isMissingDirMode = (input: unknown): input is MissingDirMode => MISSING_DIR_MODES.some((mode) => mode === input);
export const sanitizeMissingDir = (input: unknown): MissingDirMode => (isMissingDirMode(input) ? input : MISSING_DIR_DEFAULT);

export const CREATE_DIR_ROUTE = "/api/create-dir";

export interface CreateDirRequest {
  path: string;
  gitInit: boolean;
}

/** `git-init` leaves the folder in place: it was made, and only the repository was not. */
const CREATE_DIR_FAILURES = ["not-absolute", "mkdir", "git-init"] as const;
export type CreateDirFailure = (typeof CREATE_DIR_FAILURES)[number];

export interface CreateDirRefusal {
  reason: CreateDirFailure;
  detail: string;
}

export const isCreateDirRefusal = (value: unknown): value is CreateDirRefusal =>
  isRecord(value) && CREATE_DIR_FAILURES.some((reason) => reason === value.reason) && typeof value.detail === "string";
