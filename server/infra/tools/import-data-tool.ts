// Host tool: `importData` (#3986) — find and fetch a table from an outside data source, saved as a
// CSV under the workspace artifacts root for presentSpreadsheet to read. A host tool because it
// needs the key saved in Settings (server/config/data-source-keys.ts) and the artifacts root.
// The key is read here and never appears in anything the agent is told.
import type { ToolDefinition } from "gui-chat-protocol";
import { isRecord } from "../../../common/isRecord.js";
import { DATA_SOURCES, isDataSourceId, type DataSourceId } from "../../../common/dataSources.js";
import { ESTAT_CREDIT, toCsv, type EstatData, type EstatTable, type Parsed } from "../../backends/dataSources/estatParse.js";
import { fetchEstat, searchEstat } from "../../backends/dataSources/estatClient.js";

export const IMPORT_DATA_TOOL_NAME = "importData";
const ACTIONS = ["search", "fetch"] as const;
const MAX_QUERY_CHARS = 200;
const TABLE_ID_RE = /^\d{1,20}$/;
const YEAR_OR_MONTH_RE = /^(?:\d{4}|\d{6})$/;
/** A year (2020), a month (202001), or a span of either joined by one hyphen. */
const isSurveyYears = (text: string): boolean => {
  const parts = text.split("-");
  return parts.length <= 2 && parts.every((part) => YEAR_OR_MONTH_RE.test(part));
};

export const IMPORT_DATA: ToolDefinition = {
  type: "function",
  name: IMPORT_DATA_TOOL_NAME,
  description:
    "Find and fetch statistics from an outside data source (first: e-Stat, Japan's official government statistics). `search` lists matching tables; `fetch` saves one table as a CSV in the workspace and returns its path, columns and the source credit.",
  prompt:
    "Use `importData` when the user wants public statistics they do not have as a file. Call `search` first and show the user the candidate tables (title, statistics name, agency, survey date) to choose from; never fetch a table they did not pick. " +
    "Then `fetch` it and hand the CSV path to `presentSpreadsheet` (csv.file). Put the credit and the table's name, agency and fetch time on a sheet of their own named Source; e-Stat's terms require the credit wherever its data is shown. " +
    "If the answer says no key is set, tell the user where to set it and stop.",
  parameters: {
    type: "object",
    properties: {
      action: { type: "string", enum: [...ACTIONS], description: "`search` for tables, or `fetch` one table by its id." },
      source: { type: "string", enum: DATA_SOURCES.map((source) => source.id), description: "The data source. `estat`: e-Stat." },
      query: { type: "string", description: "search: words to look for in table titles, in Japanese for e-Stat (e.g. 人口推計, 消費者物価指数)." },
      surveyYears: { type: "string", description: "search, optional: a year (2020), a month (202001), or a span (2015-2020)." },
      tableId: { type: "string", description: "fetch: the table id `search` returned." },
    },
    required: ["action", "source"],
  },
};

/** What one source does. A Record over every id, so a source added to DATA_SOURCES without one is a type error. */
export interface DataSourceAdapter {
  search: (key: string, query: string, surveyYears: string | undefined) => Promise<Parsed<{ tables: EstatTable[]; total: number }>>;
  fetchTable: (key: string, tableId: string) => Promise<Parsed<EstatData>>;
}

const ADAPTERS: Record<DataSourceId, DataSourceAdapter> = {
  estat: { search: (key, query, surveyYears) => searchEstat(key, query, surveyYears), fetchTable: (key, tableId) => fetchEstat(key, tableId) },
};

export interface ImportDataDeps {
  key: (id: DataSourceId) => Promise<string | null>;
  /** Writes under the artifacts root and answers the file's absolute path. */
  saveArtifact: (relativePath: string, text: string) => Promise<string>;
  adapters?: Record<DataSourceId, DataSourceAdapter>;
  now?: () => Date;
}

const signupUrlOf = (id: DataSourceId): string => DATA_SOURCES.find((source) => source.id === id)?.signupUrl ?? "";
const envVarOf = (id: DataSourceId): string => DATA_SOURCES.find((source) => source.id === id)?.envVar ?? "";

const noKeyMessage = (id: DataSourceId): string =>
  `No ${id} key is set, so nothing was fetched. Ask the user to save one in Settings > Integrations > Data sources ` +
  `(free, from ${signupUrlOf(id)}), or to set ${envVarOf(id)} in the server's environment, then try again.`;

const describeTable = (table: EstatTable): string =>
  [table.id, table.title, table.statName, table.govOrg, `survey ${table.surveyDate || "?"}`, `updated ${table.updatedDate || "?"}`].join(" | ");

function searchMessage(answer: { tables: EstatTable[]; total: number }, query: string): string {
  if (answer.tables.length === 0) return `No e-Stat table matches "${query}". Try other words, or a broader term.`;
  const more =
    answer.total > answer.tables.length ? ` (${answer.total} match; the first ${answer.tables.length} are listed — narrow the words to see others)` : "";
  return [`e-Stat tables for "${query}"${more}. Columns: id | title | statistics | agency | survey | updated.`, ...answer.tables.map(describeTable)].join("\n");
}

const stamp = (date: Date): string =>
  date
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d+Z$/, "Z");

/** presentSpreadsheet's own limit on a CSV file. */
const SPREADSHEET_CSV_MAX_BYTES = 16 * 1024 * 1024;

interface Saved {
  absolutePath: string;
  workspacePath: string;
  bytes: number;
}

function fetchMessage(data: EstatData, saved: Saved, fetchedAt: Date): string {
  const lines = [
    `Saved ${data.rows.length} rows to ${saved.absolutePath}`,
    saved.bytes > SPREADSHEET_CSV_MAX_BYTES
      ? "The file is larger than presentSpreadsheet reads (16 MB): aggregate it first, as mulmoterminal-data-analysis does for a large file."
      : `For presentSpreadsheet: csv: { "file": "${saved.workspacePath}" }`,
    `Columns: ${data.header.join(", ")}`,
    `Table: ${data.table.title} (${data.table.statName}, ${data.table.govOrg}), id ${data.table.id}, fetched ${fetchedAt.toISOString()}`,
  ];
  if (data.total > data.rows.length)
    lines.push(`Only the first ${data.rows.length} of ${data.total} rows were taken (e-Stat's limit per answer); tell the user.`);
  const symbols = data.notes.map((note) => [note.symbol, note.meaning].join(" = "));
  if (symbols.length > 0) lines.push(`Symbols in the value column: ${symbols.join("; ")}`);
  lines.push(`Credit to show with the data: ${ESTAT_CREDIT}`);
  return lines.join("\n");
}

type Call =
  { action: "search"; source: DataSourceId; query: string; surveyYears: string | undefined } | { action: "fetch"; source: DataSourceId; tableId: string };

const trimmed = (value: unknown): string => (typeof value === "string" ? value.trim() : "");

function readSearch(input: Record<string, unknown>, source: DataSourceId): Parsed<Call> {
  const query = trimmed(input.query);
  if (query === "" || query.length > MAX_QUERY_CHARS) return { ok: false, error: `search needs a query of 1 to ${MAX_QUERY_CHARS} characters` };
  const surveyYears = trimmed(input.surveyYears) || undefined;
  if (surveyYears !== undefined && !isSurveyYears(surveyYears))
    return { ok: false, error: "surveyYears is a year (2020), a month (202001) or a span (2015-2020)" };
  return { ok: true, value: { action: "search", source, query, surveyYears } };
}

function readFetch(input: Record<string, unknown>, source: DataSourceId): Parsed<Call> {
  const tableId = trimmed(input.tableId);
  if (!TABLE_ID_RE.test(tableId)) return { ok: false, error: "fetch needs the numeric tableId that search returned" };
  return { ok: true, value: { action: "fetch", source, tableId } };
}

function readCall(raw: unknown): Parsed<Call> {
  const input = isRecord(raw) ? raw : {};
  if (!isDataSourceId(input.source)) return { ok: false, error: `source must be one of ${DATA_SOURCES.map((source) => source.id).join(", ")}` };
  if (input.action === "search") return readSearch(input, input.source);
  if (input.action === "fetch") return readFetch(input, input.source);
  return { ok: false, error: `action must be one of ${ACTIONS.join(", ")}` };
}

async function fetchAndSave(call: Extract<Call, { action: "fetch" }>, key: string, adapter: DataSourceAdapter, deps: ImportDataDeps): Promise<string> {
  const table = await adapter.fetchTable(key, call.tableId);
  if (!table.ok) return `importData: ${table.error}`;
  if (table.value.rows.length === 0) return `Table ${call.tableId} has no rows to save.`;
  const fetchedAt = (deps.now ?? (() => new Date()))();
  const relativePath = `data/${call.source}/${call.tableId}-${stamp(fetchedAt)}.csv`;
  const csv = toCsv(table.value.header, table.value.rows);
  const absolutePath = await deps.saveArtifact(relativePath, csv);
  const saved = { absolutePath, workspacePath: `artifacts/${relativePath}`, bytes: Buffer.byteLength(csv, "utf8") };
  return fetchMessage(table.value, saved, fetchedAt);
}

/** One call: the sentences the agent reads. A failure is a sentence too, so the agent can explain it. */
export async function runImportData(raw: unknown, deps: ImportDataDeps): Promise<string> {
  const call = readCall(raw);
  if (!call.ok) return `importData: ${call.error}`;
  const key = await deps.key(call.value.source);
  if (!key) return noKeyMessage(call.value.source);
  const adapter = (deps.adapters ?? ADAPTERS)[call.value.source];
  if (call.value.action === "fetch") return fetchAndSave(call.value, key, adapter, deps);
  const found = await adapter.search(key, call.value.query, call.value.surveyYears);
  return found.ok ? searchMessage(found.value, call.value.query) : `importData: ${found.error}`;
}
