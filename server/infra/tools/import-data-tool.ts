// Host tool: `importData` (#3986, #3991) — find and fetch a table from an outside data source, saved as
// CSV under the workspace artifacts root for presentSpreadsheet to read. A host tool because it needs
// the key saved in Settings (server/config/data-source-keys.ts) and the artifacts root. The key is
// read here and never appears in anything the agent is told. What differs per source lives in its
// adapter (server/backends/dataSources/*Source.ts); the arguments, the key and the files live here.
import type { ToolDefinition } from "gui-chat-protocol";
import { isRecord } from "../../../common/isRecord.js";
import { DATA_SOURCES, isDataSourceId, type DataSourceId } from "../../../common/dataSources.js";
import type { Parsed } from "../../backends/dataSources/parsed.js";
import type { DataSourceAdapter, Dataset, DatasetTable } from "../../backends/dataSources/sourceAdapter.js";
import { toCsv } from "../../backends/dataSources/tableCsv.js";
import { estatSource } from "../../backends/dataSources/estatSource.js";
import { edinetSource } from "../../backends/dataSources/edinetSource.js";
import { DOC_ID_RE, parseFiscalYears } from "../../backends/dataSources/edinetParse.js";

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

/** What each source accepts, checked before the key is read. */
interface SourceRules {
  isId: (id: string) => boolean;
  idError: string;
  isPeriod: (period: string) => boolean;
  periodError: string;
}

const RULES: Record<DataSourceId, SourceRules> = {
  estat: {
    isId: (id) => TABLE_ID_RE.test(id),
    idError: "fetch needs the numeric tableId that search returned",
    isPeriod: isSurveyYears,
    periodError: "surveyYears is a year (2020), a month (202001) or a span (2015-2020)",
  },
  edinet: {
    isId: (id) => DOC_ID_RE.test(id),
    idError: "fetch needs the document id (S and 7 more letters or digits) that search returned, as tableId",
    isPeriod: (period) => parseFiscalYears(period) !== null,
    periodError: "surveyYears for edinet is the year a fiscal year ends in (2024) or a span of at most 3 (2022-2024)",
  },
};

export const IMPORT_DATA: ToolDefinition = {
  type: "function",
  name: IMPORT_DATA_TOOL_NAME,
  description:
    "Find and fetch data from an outside source: e-Stat (Japan's official government statistics) or EDINET (Japanese companies' annual securities reports). `search` lists candidates; `fetch` saves the one the user picks as CSV in the workspace and returns its path, columns and the source credit.",
  prompt:
    "Use `importData` when the user wants public statistics or a Japanese company's reported figures they do not have as a file. Call `search` first and show the user the candidates to choose from; never fetch one they did not pick. " +
    "An EDINET search names one company: when several match, ask which and search again with its EDINET code. It looks through EDINET's daily lists one day at a time, so it can take a minute per fiscal year. " +
    "Then `fetch` it and hand the CSV path to `presentSpreadsheet` (csv.file). Put the credit and what was fetched, from where and when, on a sheet of their own named Source; both sources' terms require the credit wherever their data is shown. " +
    "If the answer says no key is set, tell the user where to set it and stop.",
  parameters: {
    type: "object",
    properties: {
      action: { type: "string", enum: [...ACTIONS], description: "`search` for candidates, or `fetch` one by its id." },
      source: {
        type: "string",
        enum: DATA_SOURCES.map((source) => source.id),
        description: "The data source. `estat`: e-Stat statistics. `edinet`: EDINET annual reports.",
      },
      query: {
        type: "string",
        description:
          "search: for estat, words in table titles, in Japanese (人口推計, 消費者物価指数); for edinet, a company name, its four-digit stock code, or its EDINET code (E02144).",
      },
      surveyYears: {
        type: "string",
        description:
          "search, optional: for estat, a year (2020), a month (202001) or a span (2015-2020); for edinet, the year a fiscal year ends in (2024) or up to 3 (2022-2024), default the latest.",
      },
      tableId: { type: "string", description: "fetch: the id `search` returned — an e-Stat table id, or an EDINET document id (S100…)." },
    },
    required: ["action", "source"],
  },
};

const ADAPTERS: Record<DataSourceId, DataSourceAdapter> = { estat: estatSource, edinet: edinetSource };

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

const stamp = (date: Date): string =>
  date
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d+Z$/, "Z");

/** presentSpreadsheet's own limit on a CSV file. */
const SPREADSHEET_CSV_MAX_BYTES = 16 * 1024 * 1024;

interface Saved {
  table: DatasetTable;
  absolutePath: string;
  workspacePath: string;
  bytes: number;
}

function shownLines(saved: Saved): string[] {
  return [
    `Saved ${saved.table.rows.length} rows to ${saved.absolutePath}`,
    saved.bytes > SPREADSHEET_CSV_MAX_BYTES
      ? "The file is larger than presentSpreadsheet reads (16 MB): aggregate it first, as mulmoterminal-data-analysis does for a large file."
      : `For presentSpreadsheet: csv: { "file": "${saved.workspacePath}" }`,
    `Columns: ${saved.table.header.join(", ")}`,
  ];
}

const besideLine = (saved: Saved): string =>
  `Also saved ${saved.table.rows.length} rows, ${saved.table.about}, to ${saved.absolutePath} (csv.file "${saved.workspacePath}")`;

function fetchMessage(saved: Saved[], dataset: Dataset, fetchedAt: Date): string {
  const [shown, ...beside] = saved;
  return [...(shown ? shownLines(shown) : []), ...beside.map(besideLine), ...dataset.describe(fetchedAt)].join("\n");
}

type Call =
  { action: "search"; source: DataSourceId; query: string; surveyYears: string | undefined } | { action: "fetch"; source: DataSourceId; tableId: string };

const trimmed = (value: unknown): string => (typeof value === "string" ? value.trim() : "");

function readSearch(input: Record<string, unknown>, source: DataSourceId): Parsed<Call> {
  const query = trimmed(input.query);
  if (query === "" || query.length > MAX_QUERY_CHARS) return { ok: false, error: `search needs a query of 1 to ${MAX_QUERY_CHARS} characters` };
  const surveyYears = trimmed(input.surveyYears) || undefined;
  if (surveyYears !== undefined && !RULES[source].isPeriod(surveyYears)) return { ok: false, error: RULES[source].periodError };
  return { ok: true, value: { action: "search", source, query, surveyYears } };
}

function readFetch(input: Record<string, unknown>, source: DataSourceId): Parsed<Call> {
  const tableId = trimmed(input.tableId);
  if (!RULES[source].isId(tableId)) return { ok: false, error: RULES[source].idError };
  return { ok: true, value: { action: "fetch", source, tableId } };
}

function readCall(raw: unknown): Parsed<Call> {
  const input = isRecord(raw) ? raw : {};
  if (!isDataSourceId(input.source)) return { ok: false, error: `source must be one of ${DATA_SOURCES.map((source) => source.id).join(", ")}` };
  if (input.action === "search") return readSearch(input, input.source);
  if (input.action === "fetch") return readFetch(input, input.source);
  return { ok: false, error: `action must be one of ${ACTIONS.join(", ")}` };
}

async function saveTable(call: Extract<Call, { action: "fetch" }>, table: DatasetTable, fetchedAt: Date, deps: ImportDataDeps): Promise<Saved> {
  const name = [call.tableId, table.suffix, stamp(fetchedAt)].filter((part) => part !== "").join("-");
  const relativePath = `data/${call.source}/${name}.csv`;
  const csv = toCsv(table.header, table.rows);
  const absolutePath = await deps.saveArtifact(relativePath, csv);
  return { table, absolutePath, workspacePath: `artifacts/${relativePath}`, bytes: Buffer.byteLength(csv, "utf8") };
}

async function fetchAndSave(call: Extract<Call, { action: "fetch" }>, key: string, adapter: DataSourceAdapter, deps: ImportDataDeps): Promise<string> {
  const dataset = await adapter.fetchDataset(key, call.tableId);
  if (!dataset.ok) return `importData: ${dataset.error}`;
  if ((dataset.value.tables[0]?.rows.length ?? 0) === 0) return `Table ${call.tableId} has no rows to save.`;
  const fetchedAt = (deps.now ?? (() => new Date()))();
  const saved: Saved[] = [];
  for (const table of dataset.value.tables) saved.push(await saveTable(call, table, fetchedAt, deps));
  return fetchMessage(saved, dataset.value, fetchedAt);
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
  return found.ok ? found.value : `importData: ${found.error}`;
}
