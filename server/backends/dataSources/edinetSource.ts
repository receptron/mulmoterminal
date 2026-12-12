// EDINET as importData sees it: a search names one company and lists its annual reports (or, when
// the words fit several filers, lists those to choose from); a fetch saves a report's key figures
// and every item it holds.
import type { Parsed } from "./parsed.js";
import type { DataSourceAdapter, Dataset } from "./sourceAdapter.js";
import { MAX_CANDIDATES, type EdinetCompany } from "./edinetCodes.js";
import { EDINET_CREDIT, editedNote, parseFiscalYears, type EdinetDoc } from "./edinetParse.js";
import { fetchEdinet, searchEdinet, type EdinetFiling, type EdinetSearch, type YearSearch } from "./edinetClient.js";

const yearEndOf = (company: EdinetCompany): string =>
  company.fiscalYearEnd ? `year end ${company.fiscalYearEnd.month}/${company.fiscalYearEnd.day}` : "year end unknown";

const describeCompany = (company: EdinetCompany): string =>
  [company.edinetCode, company.name, company.secCode.slice(0, 4) || "-", company.listed ? "listed" : "unlisted", yearEndOf(company)].join(" | ");

function companiesMessage(companies: EdinetCompany[], query: string): string {
  if (companies.length === 0)
    return `No EDINET filer matches "${query}". Try the company's registered name, its four-digit stock code, or its EDINET code (E12345).`;
  const shown = companies.slice(0, MAX_CANDIDATES);
  const more = companies.length > shown.length ? ` (${companies.length} match; the first ${shown.length} are listed — use more of the name)` : "";
  return [
    `Several EDINET filers match "${query}"${more}. Ask the user which one, then search again with its EDINET code. Columns: EDINET code | name | stock code | listed | year end.`,
    ...shown.map(describeCompany),
  ].join("\n");
}

const describeReport = (doc: EdinetDoc): string =>
  [
    doc.docId,
    doc.docDescription,
    `period ${doc.periodStart || "?"} to ${doc.periodEnd || "?"}`,
    `filed ${doc.submitDateTime || "?"}`,
    doc.hasCsv ? "CSV" : "no CSV (cannot be fetched)",
  ].join(" | ");

const missingYear = (found: YearSearch, company: EdinetCompany): string =>
  company.fiscalYearEnd
    ? `No annual report was found for the fiscal year ending in ${found.year} (${found.daysAsked} weekdays asked). It may not be filed yet, or it was filed late.`
    : `${company.name}'s year end is not in EDINET's list of filers, so its reports cannot be looked for by date.`;

function reportsMessage(search: Extract<EdinetSearch, { kind: "reports" }>): string {
  const reports = search.years.flatMap((found) => (found.report ? [describeReport(found.report)] : []));
  const missing = search.years.filter((found) => !found.report).map((found) => missingYear(found, search.company));
  const heading = `Annual reports (有価証券報告書) of ${search.company.name} (${search.company.edinetCode}). Show them to the user to choose from. Columns: document id | description | period | filed | CSV.`;
  return [heading, ...reports, ...missing].join("\n");
}

const KEY_FIGURES_ABOUT = "the key figures over the years (主要な経営指標等の推移)";
const ALL_ITEMS_ABOUT = "every item in the filing";

export function filingDataset(docId: string, filing: EdinetFiling): Dataset {
  const all = { suffix: "all", about: ALL_ITEMS_ABOUT, header: filing.all.header, rows: filing.all.rows };
  const summary = { suffix: "summary", about: KEY_FIGURES_ABOUT, header: filing.summary.header, rows: filing.summary.rows };
  return {
    tables: summary.rows.length > 0 ? [summary, all] : [all],
    describe: (fetchedAt) => [
      `Filing: EDINET document ${docId}, fetched ${fetchedAt.toISOString()}`,
      'In EDINET\'s values "-" means an explicit zero. A blank 項目名 is an item the company defined itself. Amounts are in the 単位 column (usually yen).',
      ...(summary.rows.length > 0 ? [] : ["This filing has no key-figures section, so every item was saved as the main table."]),
      `Credit to show with the data: ${EDINET_CREDIT}`,
      ...(summary.rows.length > 0 ? [`And with the key-figures table: ${editedNote(docId)}`] : []),
    ],
  };
}

export const edinetSearchMessage = (search: EdinetSearch, query: string): string =>
  search.kind === "companies" ? companiesMessage(search.companies, query) : reportsMessage(search);

export const edinetSource: DataSourceAdapter = {
  search: async (key, query, period): Promise<Parsed<string>> => {
    const found = await searchEdinet(key, query, period === undefined ? undefined : (parseFiscalYears(period) ?? undefined));
    if (!found.ok) return found;
    return { ok: true, value: edinetSearchMessage(found.value, query) };
  },
  fetchDataset: async (key, docId): Promise<Parsed<Dataset>> => {
    const filing = await fetchEdinet(key, docId);
    return filing.ok ? { ok: true, value: filingDataset(docId, filing.value) } : filing;
  },
};
