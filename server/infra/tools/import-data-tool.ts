// Host tool: `importData` (#3986, #3991, #3995) — find and fetch a table from an outside data source, saved as
// CSV under the workspace artifacts root for presentSpreadsheet to read. A host tool because it needs
// the key saved in Settings (server/config/data-source-keys.ts) and the artifacts root. The key is
// read here, only for a source that needs one, and never appears in anything the agent is told. What differs per source lives in its
// adapter (server/backends/dataSources/*Source.ts); the arguments, the key and the files live here.
import type { ToolDefinition } from "gui-chat-protocol";
import { isRecord } from "../../../common/isRecord.js";
import { DATA_SOURCES, isDataSourceId, type DataSourceCredential, type DataSourceId } from "../../../common/dataSources.js";
import type { Parsed } from "../../backends/dataSources/parsed.js";
import type { DataSourceAdapter, Dataset, DatasetTable } from "../../backends/dataSources/sourceAdapter.js";
import { toCsv } from "../../backends/dataSources/tableCsv.js";
import { estatSource } from "../../backends/dataSources/estatSource.js";
import { edinetSource } from "../../backends/dataSources/edinetSource.js";
import { DOC_ID_RE, parseFiscalYears } from "../../backends/dataSources/edinetParse.js";
import { bojSource } from "../../backends/dataSources/bojSource.js";
import { MAX_FETCH_CODES, parseBojId } from "../../backends/dataSources/bojParse.js";
import { parseYears } from "../../backends/dataSources/years.js";
import { fileStem } from "../../backends/dataSources/fileStem.js";
import { gbizSource } from "../../backends/dataSources/gbizSource.js";
import { fredSource } from "../../backends/dataSources/fredSource.js";
import { secSource } from "../../backends/dataSources/secSource.js";
import { houjinSource } from "../../backends/dataSources/houjinSource.js";
import { MAX_FETCH_NUMBERS, parseCorporateNumbers } from "../../backends/dataSources/houjinParse.js";
import { CIK_RE } from "../../backends/dataSources/secParse.js";
import { MAX_FETCH_SERIES, parseFredIds } from "../../backends/dataSources/fredParse.js";
import { CORPORATE_NUMBER_RE } from "../../backends/dataSources/gbizParse.js";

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

/** Sources importData reads that need no key, so Settings does not list them. */
const KEYLESS_SOURCE_IDS = ["boj"] as const;
type ImportSourceId = DataSourceId | (typeof KEYLESS_SOURCE_IDS)[number];
const IMPORT_SOURCE_IDS: readonly ImportSourceId[] = [...DATA_SOURCES.map((source) => source.id), ...KEYLESS_SOURCE_IDS];
const isImportSourceId = (value: unknown): value is ImportSourceId => IMPORT_SOURCE_IDS.some((id) => id === value);

/** What each source accepts, checked before the key is read. */
interface SourceRules {
  isId: (id: string) => boolean;
  idError: string;
  isPeriod: (period: string) => boolean;
  periodError: string;
  /** Whether a fetch takes surveyYears too; the others ignore it there, as they always have. */
  fetchTakesPeriod?: boolean;
}

const RULES: Record<ImportSourceId, SourceRules> = {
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
  gbiz: {
    isId: (id) => CORPORATE_NUMBER_RE.test(id),
    idError: "fetch needs the 13-digit corporate number that search returned, as tableId",
    isPeriod: () => false,
    periodError: "gbiz takes no surveyYears: a fetch saves every period gBizINFO holds",
  },
  houjin: {
    isId: (id) => parseCorporateNumbers(id) !== null,
    idError: `fetch needs the 13-digit corporate numbers that search returned (up to ${MAX_FETCH_NUMBERS}, comma-separated), as tableId`,
    isPeriod: () => false,
    periodError: "houjin takes no surveyYears: a fetch saves each corporation's whole change history",
  },
  fred: {
    isId: (id) => parseFredIds(id) !== null,
    idError: `fetch needs the series id that search returned, as tableId: up to ${MAX_FETCH_SERIES} ids joined by commas (UNRATE,CPIAUCSL)`,
    isPeriod: (period) => parseYears(period) !== null,
    periodError: "surveyYears for fred is a year (2024) or a span of years (2015-2024)",
    fetchTakesPeriod: true,
  },
  sec: {
    isId: (id) => CIK_RE.test(id),
    idError: "fetch needs the CIK that search returned (up to 10 digits), as tableId",
    isPeriod: (period) => parseYears(period) !== null,
    periodError: "surveyYears for sec is the year a fiscal year ends in (2024) or a span of years (2015-2024)",
    fetchTakesPeriod: true,
  },
  boj: {
    isId: (id) => parseBojId(id) !== null,
    idError: `fetch needs the id that search returned, as tableId: a database and series codes (FM08'FXERD01), up to ${MAX_FETCH_CODES} codes of one database joined by commas`,
    isPeriod: (period) => parseYears(period) !== null,
    periodError: "surveyYears for boj is a year (2024) or a span of years (2015-2024)",
    fetchTakesPeriod: true,
  },
};

export const IMPORT_DATA: ToolDefinition = {
  type: "function",
  name: IMPORT_DATA_TOOL_NAME,
  description:
    "Find and fetch data from an outside source: e-Stat (Japan's official government statistics), EDINET (Japanese companies' annual securities reports), gBizINFO (a Japanese company's public record: basic facts, key figures, subsidies, government procurement, patents, certifications, commendations, workplace figures) the National Tax Agency's corporate numbers (any Japanese corporation's registered name, address, kind and history of changes, closures and mergers) the Bank of Japan's time series (interest rates, exchange rates, money stock, price indexes, TANKAN, flow of funds, balance of payments) FRED (US and international economic time series from the Federal Reserve Bank of St. Louis: GDP, unemployment, CPI, interest rates and many more) or SEC EDGAR (US-listed companies' annual figures from their XBRL filings: revenue, profit, assets, cash flow, EPS and every other reported item). `search` lists candidates; `fetch` saves the one the user picks as CSV in the workspace and returns its path, columns and the source credit.",
  prompt:
    "Use `importData` when the user wants public statistics or a Japanese company's reported figures they do not have as a file. Call `search` first and show the user the candidates to choose from; never fetch one they did not pick. " +
    "An EDINET search names one company: when several match, ask which and search again with its EDINET code. It looks through EDINET's daily lists one day at a time, so it can take a minute per fiscal year. " +
    "A gBizINFO search takes part of a company's name or its 13-digit corporate number; a fetch saves that company's whole record, a file per part. " +
    "A corporate-number (houjin) search takes part of a corporation's name or its 13-digit number; a fetch saves up to ten corporations' records with their whole change history. " +
    "A FRED search takes words in English and lists the most popular series; a series marked as third-party copyright needs its owner's permission beyond personal use, so tell the user. " +
    "An SEC EDGAR search takes a company's name, ticker or CIK; a fetch saves its annual figures by fiscal year end. " +
    "A Bank of Japan search starts with a database code (`FM08 ドル`); without one it lists the databases to choose from. " +
    "Then `fetch` it and hand the CSV path to `presentSpreadsheet` (csv.file). Put the credit and what was fetched, from where and when, on a sheet of their own named Source; every source's terms require the credit wherever its data is shown. " +
    "If the answer says no key is set, tell the user where to set it and stop.",
  parameters: {
    type: "object",
    properties: {
      action: { type: "string", enum: [...ACTIONS], description: "`search` for candidates, or `fetch` one by its id." },
      source: {
        type: "string",
        enum: [...IMPORT_SOURCE_IDS],
        description:
          "The data source. `estat`: e-Stat statistics. `edinet`: EDINET annual reports. `gbiz`: gBizINFO company records. `houjin`: National Tax Agency corporate numbers. `fred`: FRED economic time series. `sec`: SEC EDGAR company financials. `boj`: Bank of Japan time series (no key needed).",
      },
      query: {
        type: "string",
        description:
          "search: for estat, words in table titles, in Japanese (人口推計, 消費者物価指数); for edinet, a company name, its four-digit stock code, or its EDINET code (E02144); for gbiz, part of a company's name or its 13-digit corporate number; for houjin, part of a corporation's name (トヨタ自動車) or its corporate number; for fred, words in English (unemployment rate); for sec, a company's name, ticker (AAPL) or CIK; for boj, a database code then words in series names, in Japanese (FM08 ドル), or words alone to find the database.",
      },
      surveyYears: {
        type: "string",
        description:
          "Optional. search: for estat, a year (2020), a month (202001) or a span (2015-2020); for edinet, the year a fiscal year ends in (2024) or up to 3 (2022-2024), default the latest. fetch, for boj, fred and sec only: the years to keep (2024 or 2015-2024; for sec, the year a fiscal year ends in), default all.",
      },
      tableId: {
        type: "string",
        description:
          "fetch: the id `search` returned — an e-Stat table id, an EDINET document id (S100…), a corporate number for gbiz, corporate numbers for houjin (up to 10, comma-separated), FRED series ids (UNRATE,CPIAUCSL), an SEC CIK (320193), or Bank of Japan series (FM08'FXERD01,FXERD02).",
      },
    },
    required: ["action", "source"],
  },
};

const ADAPTERS: Record<ImportSourceId, DataSourceAdapter> = {
  estat: estatSource,
  edinet: edinetSource,
  gbiz: gbizSource,
  houjin: houjinSource,
  fred: fredSource,
  sec: secSource,
  boj: bojSource,
};

export interface ImportDataDeps {
  key: (id: DataSourceId) => Promise<string | null>;
  /** Writes under the artifacts root and answers the file's absolute path. */
  saveArtifact: (relativePath: string, text: string) => Promise<string>;
  adapters?: Record<ImportSourceId, DataSourceAdapter>;
  now?: () => Date;
}

const signupUrlOf = (id: DataSourceId): string => DATA_SOURCES.find((source) => source.id === id)?.signupUrl ?? "";
const envVarOf = (id: DataSourceId): string => DATA_SOURCES.find((source) => source.id === id)?.envVar ?? "";

const credentialOf = (id: DataSourceId): DataSourceCredential => DATA_SOURCES.find((source) => source.id === id)?.credential ?? "key";

const noKeyMessage = (id: DataSourceId): string =>
  credentialOf(id) === "contact"
    ? `No ${id} contact is set, so nothing was fetched. The source needs no key, but its access policy asks every automated client to name a contact (${signupUrlOf(id)}). ` +
      `Ask the user to save their own email address in Settings > Integrations > Data sources, or to set ${envVarOf(id)} in the server's environment, then try again; it is sent to the source with each request.`
    : `No ${id} key is set, so nothing was fetched. Ask the user to save one in Settings > Integrations > Data sources ` +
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
  | { action: "search"; source: ImportSourceId; query: string; surveyYears: string | undefined }
  | { action: "fetch"; source: ImportSourceId; tableId: string; surveyYears: string | undefined };

const trimmed = (value: unknown): string => (typeof value === "string" ? value.trim() : "");

function readPeriod(input: Record<string, unknown>, source: ImportSourceId): Parsed<string | undefined> {
  const surveyYears = trimmed(input.surveyYears) || undefined;
  if (surveyYears !== undefined && !RULES[source].isPeriod(surveyYears)) return { ok: false, error: RULES[source].periodError };
  return { ok: true, value: surveyYears };
}

function readSearch(input: Record<string, unknown>, source: ImportSourceId): Parsed<Call> {
  const query = trimmed(input.query);
  if (query === "" || query.length > MAX_QUERY_CHARS) return { ok: false, error: `search needs a query of 1 to ${MAX_QUERY_CHARS} characters` };
  const surveyYears = readPeriod(input, source);
  return surveyYears.ok ? { ok: true, value: { action: "search", source, query, surveyYears: surveyYears.value } } : surveyYears;
}

function readFetch(input: Record<string, unknown>, source: ImportSourceId): Parsed<Call> {
  const tableId = trimmed(input.tableId);
  if (!RULES[source].isId(tableId)) return { ok: false, error: RULES[source].idError };
  const surveyYears = RULES[source].fetchTakesPeriod ? readPeriod(input, source) : { ok: true as const, value: undefined };
  return surveyYears.ok ? { ok: true, value: { action: "fetch", source, tableId, surveyYears: surveyYears.value } } : surveyYears;
}

function readCall(raw: unknown): Parsed<Call> {
  const input = isRecord(raw) ? raw : {};
  if (!isImportSourceId(input.source)) return { ok: false, error: `source must be one of ${IMPORT_SOURCE_IDS.join(", ")}` };
  if (input.action === "search") return readSearch(input, input.source);
  if (input.action === "fetch") return readFetch(input, input.source);
  return { ok: false, error: `action must be one of ${ACTIONS.join(", ")}` };
}

async function saveTable(call: Extract<Call, { action: "fetch" }>, table: DatasetTable, fetchedAt: Date, deps: ImportDataDeps): Promise<Saved> {
  const name = [fileStem(call.tableId), table.suffix, stamp(fetchedAt)].filter((part) => part !== "").join("-");
  const relativePath = `data/${call.source}/${name}.csv`;
  const csv = toCsv(table.header, table.rows);
  const absolutePath = await deps.saveArtifact(relativePath, csv);
  return { table, absolutePath, workspacePath: `artifacts/${relativePath}`, bytes: Buffer.byteLength(csv, "utf8") };
}

async function fetchAndSave(call: Extract<Call, { action: "fetch" }>, key: string, adapter: DataSourceAdapter, deps: ImportDataDeps): Promise<string> {
  const dataset = await adapter.fetchDataset(key, call.tableId, call.surveyYears);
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
  const source = call.value.source;
  const key = isDataSourceId(source) ? await deps.key(source) : "";
  if (isDataSourceId(source) && !key) return noKeyMessage(source);
  const adapter = (deps.adapters ?? ADAPTERS)[call.value.source];
  if (call.value.action === "fetch") return fetchAndSave(call.value, key ?? "", adapter, deps);
  const found = await adapter.search(key ?? "", call.value.query, call.value.surveyYears);
  return found.ok ? found.value : `importData: ${found.error}`;
}
