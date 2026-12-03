// The messages between the main thread and the thread that starts git (#3801). They cross a thread
// as plain data, so each side checks what it received rather than trusting a type.
import { isRecord } from "../../common/isRecord.js";
import type { ToolEnd, ToolRun } from "./run-tool.js";

export interface ToolWorkerRunOptions {
  cwd?: string | undefined;
  env?: Record<string, string | undefined> | undefined;
  timeoutMs: number;
  maxStdoutBytes?: number | undefined;
}

export type ToolWorkerRequest = { kind: "run"; id: number; bin: string; args: string[]; opts: ToolWorkerRunOptions } | { kind: "cancel"; id: number };

export interface ToolWorkerReply {
  id: number;
  run: ToolRun;
}

const TOOL_ENDS: readonly ToolEnd[] = ["exit", "spawn-error", "timeout", "abort", "overflow"];

const isId = (value: unknown): value is number => typeof value === "number" && Number.isInteger(value);
const isStringArray = (value: unknown): value is string[] => Array.isArray(value) && value.every((item) => typeof item === "string");
const isOptionalString = (value: unknown): value is string | undefined => value === undefined || typeof value === "string";
const isOptionalNumber = (value: unknown): value is number | undefined => value === undefined || typeof value === "number";
const isEnv = (value: unknown): value is Record<string, string | undefined> | undefined =>
  value === undefined || (isRecord(value) && Object.values(value).every(isOptionalString));

function isRunOptions(value: unknown): value is ToolWorkerRunOptions {
  return isRecord(value) && typeof value.timeoutMs === "number" && isOptionalString(value.cwd) && isEnv(value.env) && isOptionalNumber(value.maxStdoutBytes);
}

export function isToolWorkerRequest(value: unknown): value is ToolWorkerRequest {
  if (!isRecord(value) || !isId(value.id)) return false;
  if (value.kind === "cancel") return true;
  return value.kind === "run" && typeof value.bin === "string" && isStringArray(value.args) && isRunOptions(value.opts);
}

const isToolEnd = (value: unknown): value is ToolEnd => TOOL_ENDS.some((end) => end === value);

function isToolRun(value: unknown): value is ToolRun {
  return (
    isRecord(value) &&
    isToolEnd(value.end) &&
    (value.code === null || typeof value.code === "number") &&
    typeof value.stdout === "string" &&
    typeof value.stderr === "string"
  );
}

export function isToolWorkerReply(value: unknown): value is ToolWorkerReply {
  return isRecord(value) && isId(value.id) && isToolRun(value.run);
}
