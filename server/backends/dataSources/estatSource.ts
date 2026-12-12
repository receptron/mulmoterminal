// e-Stat as importData sees it: a search answered as a list of tables, a fetch as one long table.
import type { Parsed } from "./parsed.js";
import type { DataSourceAdapter, Dataset } from "./sourceAdapter.js";
import { ESTAT_CREDIT, type EstatData, type EstatTable } from "./estatParse.js";
import { fetchEstat, searchEstat } from "./estatClient.js";

const describeTable = (table: EstatTable): string =>
  [table.id, table.title, table.statName, table.govOrg, `survey ${table.surveyDate || "?"}`, `updated ${table.updatedDate || "?"}`].join(" | ");

export function estatSearchMessage(answer: { tables: EstatTable[]; total: number }, query: string): string {
  if (answer.tables.length === 0) return `No e-Stat table matches "${query}". Try other words, or a broader term.`;
  const more =
    answer.total > answer.tables.length ? ` (${answer.total} match; the first ${answer.tables.length} are listed — narrow the words to see others)` : "";
  return [`e-Stat tables for "${query}"${more}. Columns: id | title | statistics | agency | survey | updated.`, ...answer.tables.map(describeTable)].join("\n");
}

function describeData(data: EstatData, fetchedAt: Date): string[] {
  const lines = [`Table: ${data.table.title} (${data.table.statName}, ${data.table.govOrg}), id ${data.table.id}, fetched ${fetchedAt.toISOString()}`];
  if (data.total > data.rows.length)
    lines.push(`Only the first ${data.rows.length} of ${data.total} rows were taken (e-Stat's limit per answer); tell the user.`);
  const symbols = data.notes.map((note) => [note.symbol, note.meaning].join(" = "));
  if (symbols.length > 0) lines.push(`Symbols in the value column: ${symbols.join("; ")}`);
  lines.push(`Credit to show with the data: ${ESTAT_CREDIT}`);
  return lines;
}

export const estatDataset = (data: EstatData): Dataset => ({
  tables: [{ suffix: "", about: "", header: data.header, rows: data.rows }],
  describe: (fetchedAt) => describeData(data, fetchedAt),
});

export const estatSource: DataSourceAdapter = {
  search: async (key, query, surveyYears): Promise<Parsed<string>> => {
    const found = await searchEstat(key, query, surveyYears);
    return found.ok ? { ok: true, value: estatSearchMessage(found.value, query) } : found;
  },
  fetchDataset: async (key, tableId): Promise<Parsed<Dataset>> => {
    const data = await fetchEstat(key, tableId);
    return data.ok ? { ok: true, value: estatDataset(data.value) } : data;
  },
};
