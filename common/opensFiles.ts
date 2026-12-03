// Which files an app opens, as the app itself declares it (#3838): the file tree's right-click menu
// offers "Open in <app>" on a file whose extension the app names. A MulmoTerminal extension — a
// local plugin's definition.js exports OPENS_FILES beside TOOL_DEFINITION, and gui-chat-protocol's
// ToolDefinition is left alone, so MulmoClaude never reads it.
//
// Read on both sides: the server checks a declaration against the tool's own parameters when it
// loads the plugin, and the page reads the copy `/api/apps` hands it back through the same shape check.
import { isRecord } from "./isRecord.js";
import { isUnknownArray } from "./isUnknownArray.js";

export interface OpensFiles {
  /** Lower case, each starting with a dot. */
  extensions: string[];
  /** The argument the file's absolute path goes in. */
  pathArgument: string;
  /** What else every call carries — required arguments filled with an empty value. */
  arguments: Record<string, unknown>;
}

// A dot and at least one character that is neither a dot nor a separator.
const EXTENSION = /^\.[a-z0-9]+$/;

// What JSON can carry and read back as the same value. The declaration comes from a plugin's own
// module, so it can hold anything JavaScript can — a BigInt, a function, a cycle — and the server
// sends it on in every /api/apps and /api/tools answer, where any of those fails the whole response.
// `ancestors` is the path from the root, so a value shared twice is fine and only a cycle is refused.
function isJsonValue(value: unknown, ancestors: readonly object[] = []): boolean {
  if (value === null || typeof value === "string" || typeof value === "boolean") return true;
  if (typeof value === "number") return Number.isFinite(value);
  if (typeof value !== "object" || ancestors.includes(value)) return false;
  const inside = [...ancestors, value];
  if (isUnknownArray(value)) return value.every((item) => isJsonValue(item, inside));
  return isRecord(value) && Object.getPrototypeOf(value) === Object.prototype && Object.values(value).every((item) => isJsonValue(item, inside));
}

const isExtensionList = (value: unknown): value is string[] =>
  isUnknownArray(value) && value.length > 0 && value.every((entry) => typeof entry === "string" && EXTENSION.test(entry));

/** The declaration if it has the shape, or null. Says nothing about whether the tool takes those arguments. */
export function opensFilesFrom(value: unknown): OpensFiles | null {
  if (!isRecord(value) || !isExtensionList(value.extensions)) return null;
  const { pathArgument } = value;
  if (typeof pathArgument !== "string" || pathArgument === "") return null;
  const fixed = value.arguments === undefined ? {} : value.arguments;
  if (!isRecord(fixed) || !isJsonValue(fixed) || Object.prototype.hasOwnProperty.call(fixed, pathArgument)) return null;
  return { extensions: [...value.extensions], pathArgument, arguments: { ...fixed } };
}

const hasOwn = (record: Record<string, unknown>, name: string): boolean => Object.prototype.hasOwnProperty.call(record, name);

/** Why a declaration cannot be used with a tool whose JSON Schema is `parameters`, or null when it can: every argument
 *  it sends is one the tool takes, the path goes in a string, and every argument the tool requires is sent. */
export function opensFilesProblem(declared: unknown, parameters: unknown): string | null {
  const opensFiles = opensFilesFrom(declared);
  if (opensFiles === null)
    return "OPENS_FILES needs extensions (lower case, each starting with a dot), a pathArgument, and arguments that JSON can carry and that do not repeat it";
  const schema = isRecord(parameters) ? parameters : {};
  const properties = isRecord(schema.properties) ? schema.properties : {};
  const { pathArgument } = opensFiles;
  const unknown = [pathArgument, ...Object.keys(opensFiles.arguments)].filter((name) => !hasOwn(properties, name));
  if (unknown.length > 0) return `OPENS_FILES names arguments the tool does not take: ${unknown.join(", ")}`;
  const pathSchema = properties[pathArgument];
  if (!isRecord(pathSchema) || pathSchema.type !== "string") return `OPENS_FILES puts the path in ${pathArgument}, which the tool does not take as a string`;
  const required = isUnknownArray(schema.required) ? schema.required.filter((name): name is string => typeof name === "string") : [];
  const missing = required.filter((name) => name !== pathArgument && !hasOwn(opensFiles.arguments, name));
  return missing.length === 0 ? null : `OPENS_FILES leaves out arguments the tool requires: ${missing.join(", ")}`;
}

/** The file name's extension, lower case with its dot, or null for a name without one (`.env` has none). */
export function fileExtension(filePath: string): string | null {
  const name = filePath.slice(Math.max(filePath.lastIndexOf("/"), filePath.lastIndexOf("\\")) + 1);
  const dot = name.lastIndexOf(".");
  return dot <= 0 ? null : name.slice(dot).toLowerCase();
}

export const opensFile = (opensFiles: OpensFiles, filePath: string): boolean => {
  const extension = fileExtension(filePath);
  return extension !== null && opensFiles.extensions.includes(extension);
};

/** The arguments a call opening `absolutePath` sends. */
export const opensFilesArguments = (opensFiles: OpensFiles, absolutePath: string): Record<string, unknown> => ({
  ...opensFiles.arguments,
  [opensFiles.pathArgument]: absolutePath,
});
