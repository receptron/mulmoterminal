// SEC EDGAR as importData sees it: a search lists the companies a name, ticker or CIK fits; a fetch
// saves a company's annual figures as its key figures plus every annual item its XBRL facts hold.
import type { Parsed } from "./parsed.js";
import type { DataSourceAdapter, Dataset } from "./sourceAdapter.js";
import {
  CIK_RE,
  FACTS_HEADER,
  KEY_FIGURES_HEADER,
  MAX_CANDIDATES,
  SEC_CREDIT,
  factRows,
  inYears,
  keyFigureRows,
  matchCompanies,
  type SecCompany,
  type SecFacts,
} from "./secParse.js";
import { fetchCompanies, fetchCompanyFacts } from "./secClient.js";
import { parseYears, yearsText } from "./years.js";

const MAX_QUERY_CHARS = 100;

const describeCompany = (company: SecCompany): string => [company.cik, company.tickers.join("/") || "-", company.name].join(" | ");

export function companiesMessage(found: SecCompany[], query: string): string {
  if (found.length === 0) return `No company in SEC EDGAR's list fits "${query}". Try the ticker (AAPL), more of the registered name, or the CIK.`;
  const shown = found.slice(0, MAX_CANDIDATES);
  const more = found.length > shown.length ? ` ${found.length} fit; the first ${shown.length} are listed — add more of the name.` : "";
  return [
    `Companies in SEC EDGAR that fit "${query}".${more} Show them to the user and ask which one; then fetch with its CIK as tableId. Columns: CIK | tickers | name.`,
    ...shown.map(describeCompany),
  ].join("\n");
}

export function secDataset(company: SecFacts, years: [number, number] | null): Dataset {
  const facts = inYears(company.facts, years);
  return {
    tables: [
      { suffix: "", about: "", header: KEY_FIGURES_HEADER, rows: keyFigureRows(facts) },
      { suffix: "facts", about: "every annual item in its XBRL financial data", header: FACTS_HEADER, rows: factRows(facts) },
    ],
    describe: (fetchedAt) => [
      `${company.name} (CIK ${company.cik}) from SEC EDGAR's XBRL company facts, fetched ${fetchedAt.toISOString()}.`,
      "Figures are from annual reports (10-K, 20-F, 40-F and their amendments), one per item and fiscal period; when a later report restates a period, its figure is the one kept. period_end is the fiscal year end; amounts are in the unit given (USD unless stated).",
      "Key figures take the first of several XBRL tags a company may use, year by year; the concept column says which. A company that reports none of them for a year has no row for it.",
      ...(years ? [`Only fiscal years ending in ${yearsText(years)} were kept.`] : []),
      `Credit to show with the data: ${SEC_CREDIT}`,
    ],
  };
}

export const secSource: DataSourceAdapter = {
  search: async (contact, query): Promise<Parsed<string>> => {
    const asked = query.trim();
    if (asked === "" || asked.length > MAX_QUERY_CHARS) return { ok: false, error: "search needs a company's name, its ticker or its CIK" };
    const companies = await fetchCompanies(contact);
    return companies.ok ? { ok: true, value: companiesMessage(matchCompanies(companies.value, asked), asked) } : companies;
  },
  fetchDataset: async (contact, id, period): Promise<Parsed<Dataset>> => {
    if (!CIK_RE.test(id)) return { ok: false, error: `${id} is not a CIK (up to 10 digits)` };
    const years = period === undefined ? null : parseYears(period);
    const facts = await fetchCompanyFacts(contact, id);
    return facts.ok ? { ok: true, value: secDataset(facts.value, years) } : facts;
  },
};
