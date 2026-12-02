// The Canvas's Apps list (#3741): an app's arguments as form fields, built from the JSON Schema the
// server describes it with, and the values typed into them back as the arguments a call sends.
import { isRecord } from "../../common/isRecord";
import { isUnknownArray } from "../../common/isUnknownArray";

/** How a field is edited. `path` is a string the file dialog can fill; `json` is anything the form
 *  has no control for (an object, an array, a union), typed as JSON. */
export type AppFieldKind = "text" | "path" | "number" | "integer" | "boolean" | "choice" | "json";

export interface AppField {
  name: string;
  kind: AppFieldKind;
  required: boolean;
  description: string;
  /** The allowed values of a `choice`. */
  choices: string[];
  /** A `json` field for an object none of whose own properties is required: left empty, it is sent as
   *  `{}`, so an app like retouchPhoto opens without the user typing JSON it does not need. */
  emptyObject: boolean;
}

/** What the user typed or picked, by field name: a checkbox's boolean, everything else as text. */
export type AppFormValues = Record<string, string | boolean>;

/** Why a field stops the call; the page words it. */
export type AppFieldProblem = "required" | "notNumber" | "notInteger" | "notJson";

export type AppArgumentsResult = { ok: true; args: Record<string, unknown> } | { ok: false; field: string; problem: AppFieldProblem };

// A string named like a file path gets the file dialog: retouchPhoto's imagePath, a video's inputPath.
const PATH_NAME = /path$/i;

const takesEmptyObject = (schema: Record<string, unknown>): boolean =>
  schema.type === "object" && (!isUnknownArray(schema.required) || schema.required.length === 0);

function kindOf(name: string, schema: Record<string, unknown>): { kind: AppFieldKind; choices: string[] } {
  if (isUnknownArray(schema.enum) && schema.enum.length > 0 && schema.enum.every((value) => typeof value === "string")) {
    return { kind: "choice", choices: schema.enum };
  }
  if (schema.type === "string") return { kind: PATH_NAME.test(name) ? "path" : "text", choices: [] };
  if (schema.type === "number" || schema.type === "integer" || schema.type === "boolean") return { kind: schema.type, choices: [] };
  return { kind: "json", choices: [] };
}

/** One field per property, required ones first and otherwise in the schema's order. A schema that
 *  is not an object of properties gives no fields: the app is then called with {}. */
export function appFormFields(parameters: unknown): AppField[] {
  if (!isRecord(parameters) || !isRecord(parameters.properties)) return [];
  const required = isUnknownArray(parameters.required) ? parameters.required.filter((name): name is string => typeof name === "string") : [];
  const fields = Object.entries(parameters.properties).map(([name, schema]): AppField => {
    const property = isRecord(schema) ? schema : {};
    return {
      name,
      ...kindOf(name, property),
      required: required.includes(name),
      description: typeof property.description === "string" ? property.description : "",
      emptyObject: takesEmptyObject(property),
    };
  });
  return [...fields.filter((field) => field.required), ...fields.filter((field) => !field.required)];
}

/** A field's starting value: unchecked for a checkbox, empty otherwise. */
export function emptyValues(fields: readonly AppField[]): AppFormValues {
  return Object.fromEntries(fields.map((field) => [field.name, field.kind === "boolean" ? false : ""]));
}

type FieldValue = { ok: true; value: unknown } | { ok: false; problem: AppFieldProblem };

function parseJson(text: string): FieldValue {
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch {
    return { ok: false, problem: "notJson" };
  }
}

function fieldValue(field: AppField, text: string): FieldValue {
  if (field.kind === "number" || field.kind === "integer") {
    const value = Number(text);
    if (!Number.isFinite(value)) return { ok: false, problem: "notNumber" };
    if (field.kind === "integer" && !Number.isInteger(value)) return { ok: false, problem: "notInteger" };
    return { ok: true, value };
  }
  if (field.kind === "json") return parseJson(text);
  return { ok: true, value: text };
}

type FieldArgument = { send: false } | { send: true; value: unknown } | { problem: AppFieldProblem };

function emptyArgument(field: AppField): FieldArgument {
  if (!field.required) return { send: false };
  return field.emptyObject ? { send: true, value: {} } : { problem: "required" };
}

/** One field's part of the arguments: sent, left out, or what stops the call. */
function fieldArgument(field: AppField, raw: string | boolean | undefined): FieldArgument {
  if (field.kind === "boolean") return raw === true || field.required ? { send: true, value: raw === true } : { send: false };
  const text = typeof raw === "string" ? raw.trim() : "";
  if (text === "") return emptyArgument(field);
  const parsed = fieldValue(field, text);
  return parsed.ok ? { send: true, value: parsed.value } : { problem: parsed.problem };
}

/** The arguments to send, or the first field that stops it. An optional field left empty is left
 *  out, so the app's own default applies; an unchecked box is sent as false only when required. */
export function appArguments(fields: readonly AppField[], values: AppFormValues): AppArgumentsResult {
  const args: Record<string, unknown> = {};
  for (const field of fields) {
    const argument = fieldArgument(field, values[field.name]);
    if ("problem" in argument) return { ok: false, field: field.name, problem: argument.problem };
    if (argument.send) args[field.name] = argument.value;
  }
  return { ok: true, args };
}
