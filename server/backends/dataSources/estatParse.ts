// e-Stat API 3.0 (https://www.e-stat.go.jp/api/), read without touching the network: the request
// URLs, and its JSON answers turned into a list of tables or one long table. A single element
// arrives as an object rather than a one-element array, and a text node as either a string or
// `{ "@code", "$" }`, so every read goes through `many` and `textOf`.
import { isRecord } from "../../../common/isRecord.js";

const ESTAT_API_BASE = "https://api.e-stat.go.jp/rest/3.0/app/json";

/** The wording e-Stat's terms require wherever its data is shown. */
export const ESTAT_CREDIT = "このサービスは、政府統計総合窓口(e-Stat)のAPI機能を使用していますが、サービスの内容は国によって保証されたものではありません。";

/** RESULT.STATUS at or above this is an error; 1 means "no match", which is an empty answer. */
const FIRST_ERROR_STATUS = 100;
const UNIT_COLUMN = "単位";
const VALUE_COLUMN = "値";

export interface EstatTable {
  id: string;
  title: string;
  statName: string;
  govOrg: string;
  surveyDate: string;
  updatedDate: string;
}

export interface EstatNote {
  symbol: string;
  meaning: string;
}

export interface EstatData {
  table: EstatTable;
  header: string[];
  rows: string[][];
  /** Rows e-Stat holds for the table; more than `rows.length` when the answer stopped early. */
  total: number;
  notes: EstatNote[];
}

export type Parsed<T> = { ok: true; value: T } | { ok: false; error: string };

export function estatSearchUrl(appId: string, searchWord: string, limit: number, surveyYears?: string): string {
  const params = new URLSearchParams({ appId, lang: "J", searchWord, limit: String(limit) });
  if (surveyYears) params.set("surveyYears", surveyYears);
  return `${ESTAT_API_BASE}/getStatsList?${params}`;
}

export function estatDataUrl(appId: string, statsDataId: string, limit: number): string {
  const params = new URLSearchParams({ appId, lang: "J", statsDataId, limit: String(limit) });
  return `${ESTAT_API_BASE}/getStatsData?${params}`;
}

const many = (value: unknown): unknown[] => {
  if (value === undefined || value === null) return [];
  return Array.isArray(value) ? value : [value];
};

const textOf = (value: unknown): string => {
  if (typeof value === "string") return value;
  if (typeof value === "number") return String(value);
  return isRecord(value) ? textOf(value.$) : "";
};

const field = (value: unknown, key: string): unknown => (isRecord(value) ? value[key] : undefined);

/** The answer's own failure, or null when RESULT says it succeeded. */
function failureOf(root: unknown): string | null {
  const result = field(root, "RESULT");
  const status = Number(field(result, "STATUS"));
  if (!Number.isFinite(status)) return "e-Stat's answer has no RESULT.STATUS";
  if (status < FIRST_ERROR_STATUS) return null;
  return `e-Stat refused the request (status ${status}): ${textOf(field(result, "ERROR_MSG")) || "no message"}`;
}

function tableOf(table: unknown): EstatTable {
  return {
    id: textOf(field(table, "@id")),
    title: textOf(field(table, "TITLE")),
    statName: textOf(field(table, "STAT_NAME")),
    govOrg: textOf(field(table, "GOV_ORG")),
    surveyDate: textOf(field(table, "SURVEY_DATE")),
    updatedDate: textOf(field(table, "UPDATED_DATE")),
  };
}

export function parseStatsList(answer: unknown): Parsed<{ tables: EstatTable[]; total: number }> {
  const root = field(answer, "GET_STATS_LIST");
  if (!isRecord(root)) return { ok: false, error: "e-Stat's answer is not a table list" };
  const failure = failureOf(root);
  if (failure) return { ok: false, error: failure };
  const list = field(root, "DATALIST_INF");
  const tables = many(field(list, "TABLE_INF")).map(tableOf);
  return { ok: true, value: { tables, total: Number(field(list, "NUMBER")) || tables.length } };
}

interface ClassAxis {
  id: string;
  name: string;
  names: Map<string, string>;
  units: Map<string, string>;
}

function axisOf(classObj: unknown): ClassAxis {
  const classes = many(field(classObj, "CLASS"));
  const pairs = (attr: string): Map<string, string> =>
    new Map(classes.map((entry): [string, string] => [textOf(field(entry, "@code")), textOf(field(entry, attr))]).filter(([, text]) => text !== ""));
  return { id: textOf(field(classObj, "@id")), name: textOf(field(classObj, "@name")), names: pairs("@name"), units: pairs("@unit") };
}

function rowOf(value: unknown, axes: ClassAxis[]): string[] {
  const cells = axes.map((axis) => ({ axis, code: textOf(field(value, `@${axis.id}`)) }));
  const labels = cells.map(({ axis, code }) => axis.names.get(code) ?? code);
  const classUnit = cells.map(({ axis, code }) => axis.units.get(code) ?? "").find((text) => text !== "") ?? "";
  return [...labels, textOf(field(value, "@unit")) || classUnit, textOf(field(value, "$"))];
}

/** Drops the unit column when no row has a unit: an empty column is noise on the sheet. */
function withoutEmptyUnit(header: string[], rows: string[][]): { header: string[]; rows: string[][] } {
  const unitIndex = header.length - 2;
  if (rows.some((row) => row[unitIndex] !== "")) return { header, rows };
  const drop = (cells: string[]): string[] => cells.filter((_, index) => index !== unitIndex);
  return { header: drop(header), rows: rows.map(drop) };
}

export function parseStatsData(answer: unknown): Parsed<EstatData> {
  const root = field(answer, "GET_STATS_DATA");
  if (!isRecord(root)) return { ok: false, error: "e-Stat's answer is not a statistics table" };
  const failure = failureOf(root);
  if (failure) return { ok: false, error: failure };
  const data = field(root, "STATISTICAL_DATA");
  const axes = many(field(field(data, "CLASS_INF"), "CLASS_OBJ")).map(axisOf);
  const dataInf = field(data, "DATA_INF");
  const values = many(field(dataInf, "VALUE"));
  const shaped = withoutEmptyUnit(
    [...axes.map((axis) => axis.name || axis.id), UNIT_COLUMN, VALUE_COLUMN],
    values.map((value) => rowOf(value, axes)),
  );
  const notes = many(field(dataInf, "NOTE")).map((note) => ({ symbol: textOf(field(note, "@char")), meaning: textOf(note) }));
  const total = Number(field(field(data, "RESULT_INF"), "TOTAL_NUMBER")) || values.length;
  return { ok: true, value: { table: tableOf(field(data, "TABLE_INF")), ...shaped, total, notes } };
}

const NEEDS_QUOTES = /[",\r\n]|^\s|\s$/;
// A spreadsheet can read a cell starting with one of these as a formula: presentSpreadsheet does for =,
// and Excel or LibreOffice opening the saved file for all four. An apostrophe before one makes the cell
// text (presentSpreadsheet shows the text after it). A plain number keeps its sign, and a lone symbol
// such as e-Stat's "-" for "no figure" cannot be a formula, so both are left as they are.
const FORMULA_START = /^[=+\-@]/;
const isPlainNumber = (cell: string): boolean => Number.isFinite(Number(cell));
const mayBeFormula = (cell: string): boolean => cell.length > 1 && FORMULA_START.test(cell) && !isPlainNumber(cell);
const asText = (cell: string): string => (mayBeFormula(cell) ? `'${cell}` : cell);
const quoted = (cell: string): string => (NEEDS_QUOTES.test(cell) ? `"${cell.replaceAll('"', '""')}"` : cell);
const csvCell = (cell: string): string => quoted(asText(cell));

export function toCsv(header: string[], rows: string[][]): string {
  const lines = [header, ...rows].map((cells) => cells.map(csvCell).join(","));
  return `${lines.join("\n")}\n`;
}
