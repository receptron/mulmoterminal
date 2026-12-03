import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { docsScopeRelative } from "./docsScope";

export const REPO_ROOT = path.resolve(import.meta.dirname, "../..");

// Every function, not a list of readers: a list always misses one more way to reach a file
// (globSync, realpath, readlink, watch, ...). Writes and existence checks are recorded too, which
// can only put a spec on the list that did not need to be — the safe direction. Upper-case names
// are classes (ReadStream, Dirent) and are left alone so `new` and instanceof keep working.
const isWrappable = (name: string, value: unknown): value is (...args: unknown[]) => unknown => typeof value === "function" && /^[a-z]/.test(name);

// Node's functions whose SECOND argument is also a path. Every other second argument is data
// (writeFile's contents, an encoding) and would read as a path to a docs file.
const TWO_PATH_FUNCTIONS: ReadonlySet<string> = new Set(["rename", "copyFile", "cp", "link", "symlink"].flatMap((name) => [name, `${name}Sync`]));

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

const wrapFunction = (name: string, original: (...args: unknown[]) => unknown): ((...args: unknown[]) => unknown) => {
  const pathArgumentCount = TWO_PATH_FUNCTIONS.has(name) ? 2 : 1;
  const wrapped = function (this: unknown, ...args: unknown[]): unknown {
    args.slice(0, pathArgumentCount).forEach(record);
    return Reflect.apply(original, this, args);
  };
  // Keeps what hangs off the original: its name and arity, realpathSync.native, and the
  // util.promisify.custom symbol on exists/read, without which promisify(fs.exists) changes.
  Object.defineProperty(wrapped, "name", { value: original.name });
  Object.defineProperty(wrapped, "length", { value: original.length });
  Reflect.ownKeys(original)
    .filter((key) => key !== "length" && key !== "name" && key !== "prototype")
    .forEach((key) => {
      const value: unknown = Reflect.get(original, key);
      Reflect.set(wrapped, key, typeof key === "string" && isWrappable(key, value) ? wrapFunction(key, value) : value);
    });
  return wrapped;
};

const wrapAll = (owner: object): void =>
  Object.keys(owner).forEach((name) => {
    const value: unknown = Reflect.get(owner, name);
    if (isWrappable(name, value)) Reflect.set(owner, name, wrapFunction(name, value));
  });

export const installDocsReadTrace = (): void => {
  const state = trace();
  if (state.patched) return;
  wrapAll(fs);
  wrapAll(fs.promises);
  // Named imports (`import { readFileSync } from "node:fs"`, and from "node:fs/promises", whose
  // module object IS fs.promises) are bindings to a snapshot; this refreshes them to the wrappers.
  syncBuiltinESMExports();
  state.patched = true;
};

export const resetDocsReads = (): void => trace().docsPaths.clear();

export const recordedDocsReads = (): string[] => [...trace().docsPaths];
