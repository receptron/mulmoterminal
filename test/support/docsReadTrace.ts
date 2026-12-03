import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { docsScopeRelative } from "./docsScope";

export const REPO_ROOT = path.resolve(import.meta.dirname, "../..");

// Existence and stat count as reads: a spec that checks a guide link resolves depends on the
// file being there just as much as one that parses it.
const SYNC_AND_CALLBACK_READERS = [
  "readFileSync",
  "readFile",
  "readdirSync",
  "readdir",
  "createReadStream",
  "openSync",
  "open",
  "opendirSync",
  "opendir",
  "existsSync",
  "statSync",
  "stat",
  "lstatSync",
  "lstat",
  "accessSync",
  "access",
] as const;
const PROMISE_READERS = ["readFile", "readdir", "open", "opendir", "stat", "lstat", "access"] as const;

type Trace = { patched: boolean; docsPaths: Set<string> };

// One per process: the worker reuses the process for the next spec file and fs is shared by them.
const TRACE_KEY = Symbol.for("mulmoterminal.docsReadTrace");
const isTrace = (value: unknown): value is Trace => typeof value === "object" && value !== null && "docsPaths" in value;

const trace = (): Trace => {
  const existing: unknown = Reflect.get(globalThis, TRACE_KEY);
  if (isTrace(existing)) return existing;
  const created: Trace = { patched: false, docsPaths: new Set() };
  Reflect.set(globalThis, TRACE_KEY, created);
  return created;
};

const toAbsolute = (target: unknown): string | undefined => {
  if (typeof target === "string") return path.resolve(target);
  if (target instanceof URL) return target.protocol === "file:" ? fileURLToPath(target) : undefined;
  if (Buffer.isBuffer(target)) return path.resolve(target.toString());
  return undefined;
};

const record = (target: unknown): void => {
  const absolute = toAbsolute(target);
  const relative = absolute === undefined ? undefined : docsScopeRelative(absolute, REPO_ROOT);
  if (relative !== undefined) trace().docsPaths.add(relative);
};

const wrapMethod = (owner: object, name: string): void => {
  const original: unknown = Reflect.get(owner, name);
  if (typeof original !== "function") return;
  const wrapped = function (this: unknown, ...args: unknown[]): unknown {
    record(args[0]);
    return Reflect.apply(original, this, args);
  };
  Reflect.set(owner, name, wrapped);
};

export const installDocsReadTrace = (): void => {
  const state = trace();
  if (state.patched) return;
  SYNC_AND_CALLBACK_READERS.forEach((name) => wrapMethod(fs, name));
  PROMISE_READERS.forEach((name) => wrapMethod(fs.promises, name));
  // Named imports (`import { readFileSync } from "node:fs"`) are bindings to a snapshot of the
  // module object; this refreshes them to the wrapped functions.
  syncBuiltinESMExports();
  state.patched = true;
};

export const resetDocsReads = (): void => trace().docsPaths.clear();

export const recordedDocsReads = (): string[] => [...trace().docsPaths];
