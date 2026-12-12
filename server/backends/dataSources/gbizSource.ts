// gBizINFO as importData sees it: a search lists the companies a name or corporate number fits; a
// fetch saves one company's record as an overview plus a table for each part that holds anything.
import type { Parsed } from "./parsed.js";
import type { DataSourceAdapter, Dataset, DatasetTable } from "./sourceAdapter.js";
import {
  CORPORATE_NUMBER_RE,
  FINANCE_HEADER,
  GBIZ_CREDIT,
  GBIZ_LISTS,
  MAX_CANDIDATES,
  OVERVIEW_HEADER,
  SHAREHOLDERS_HEADER,
  cell,
  financeRows,
  listHeader,
  listRows,
  overviewRows,
  parseGbizQuery,
  shareholderRows,
  type GbizCompany,
} from "./gbizParse.js";
import { fetchGbiz, searchGbiz, type GbizRecord } from "./gbizClient.js";

const describeCompany = (company: GbizCompany): string =>
  [company.corporateNumber, company.name, company.location || "-", company.status || "-", `updated ${company.updateDate || "?"}`].join(" | ");

export function companiesMessage(companies: GbizCompany[], query: string): string {
  if (companies.length === 0)
    return `No company in gBizINFO fits "${query}". Try part of the registered name (株式会社 can be left out) or the 13-digit corporate number.`;
  const more = companies.length >= MAX_CANDIDATES ? ` The first ${MAX_CANDIDATES} are listed; add more of the name, or the place, to narrow.` : "";
  return [
    `Companies in gBizINFO that fit "${query}".${more} Show them to the user and ask which one; then fetch with its corporate number as tableId. Columns: corporate number | name | head office | status | last update.`,
    ...companies.map(describeCompany),
  ].join("\n");
}

const table = (suffix: string, about: string, header: string[], rows: string[][]): DatasetTable => ({ suffix, about, header, rows });

export function gbizTables(record: GbizRecord): DatasetTable[] {
  const lists = GBIZ_LISTS.map((list) => table(list.key, list.about, listHeader(list), listRows(list, record.lists.get(list.key) ?? null)));
  return [
    table("", "", OVERVIEW_HEADER, overviewRows(record.basic, record.workplace)),
    table("finance", "key figures by period, from the annual report (財務情報)", FINANCE_HEADER, financeRows(record.finance)),
    table("shareholders", "major shareholders (大株主)", SHAREHOLDERS_HEADER, shareholderRows(record.finance)),
    ...lists,
  ].filter((one, index) => index === 0 || one.rows.length > 0);
}

export function gbizDataset(record: GbizRecord): Dataset {
  return {
    tables: gbizTables(record),
    describe: (fetchedAt) => [
      `${cell(record.basic.name)} (corporate number ${cell(record.basic.corporate_number)}) from gBizINFO, fetched ${fetchedAt.toISOString()}.`,
      "Each list keeps the original source (出典元) of every entry; gBizINFO gathers them from ministries and agencies. Amounts are in yen unless 単位 says otherwise.",
      ...(record.unread.length > 0 ? [`Some parts could not be read and are missing: ${record.unread.join("; ")}`] : []),
      `Credit to show with the data: ${GBIZ_CREDIT}`,
    ],
  };
}

export const gbizSource: DataSourceAdapter = {
  search: async (key, query): Promise<Parsed<string>> => {
    const parsed = parseGbizQuery(query);
    if (!parsed) return { ok: false, error: "search needs part of a company's name or its 13-digit corporate number" };
    const found = await searchGbiz(key, parsed);
    return found.ok ? { ok: true, value: companiesMessage(found.value.companies, query) } : found;
  },
  fetchDataset: async (key, id): Promise<Parsed<Dataset>> => {
    if (!CORPORATE_NUMBER_RE.test(id)) return { ok: false, error: `${id} is not a 13-digit corporate number` };
    const fetched = await fetchGbiz(key, id);
    return fetched.ok ? { ok: true, value: gbizDataset(fetched.value) } : fetched;
  },
};
