// SEC EDGAR's answers as importData uses them, pure: the contact the User-Agent carries, the company
// list a search reads, and the annual figures a company's XBRL facts hold.
import { isRecord } from "../../../common/isRecord.js";

export const SEC_TICKERS_URL = "https://www.sec.gov/files/company_tickers.json";
export const SEC_ACCESS_URL = "https://www.sec.gov/os/accessing-edgar-data";
export const SEC_CREDIT = "Source: U.S. Securities and Exchange Commission, EDGAR (XBRL company facts)";
export const MAX_CANDIDATES = 20;
const MAX_CONTACT_CHARS = 200;
const CIK_DIGITS = 10;
export const CIK_RE = /^\d{1,10}$/;
const BLANK_OR_CONTROL = /[\s\p{Cc}]/u;

export const companyFactsUrl = (cik: string): string => `https://data.sec.gov/api/xbrl/companyfacts/CIK${cik.padStart(CIK_DIGITS, "0")}.json`;

function isEmail(text: string): boolean {
  const parts = text.split("@");
  if (parts.length !== 2 || BLANK_OR_CONTROL.test(text)) return false;
  const [local = "", domain = ""] = parts;
  const dot = domain.lastIndexOf(".");
  return local !== "" && dot > 0 && dot < domain.length - 1;
}

/** What SEC asks an automated client to send: who it is and how to reach them. Null for a contact that is not an email address. */
export function userAgentFor(contact: string): string | null {
  const email = contact.trim();
  return email.length <= MAX_CONTACT_CHARS && isEmail(email) ? `MulmoTerminal ${email}` : null;
}

export interface SecCompany {
  cik: string;
  tickers: string[];
  name: string;
}

/** The company list, one entry per company with all its tickers, in the list's order. */
export function parseTickers(answer: unknown): SecCompany[] {
  const byCik = new Map<string, SecCompany>();
  const entries = isRecord(answer) ? Object.values(answer).filter(isRecord) : [];
  entries.forEach((entry) => {
    const cik = typeof entry.cik_str === "number" || typeof entry.cik_str === "string" ? String(entry.cik_str) : "";
    if (!CIK_RE.test(cik)) return;
    const ticker = typeof entry.ticker === "string" ? entry.ticker.trim() : "";
    const known = byCik.get(cik);
    if (known) {
      if (ticker !== "") known.tickers.push(ticker);
      return;
    }
    byCik.set(cik, { cik, tickers: ticker === "" ? [] : [ticker], name: typeof entry.title === "string" ? entry.title.trim() : "" });
  });
  return [...byCik.values()];
}

const words = (text: string): string[] =>
  text
    .normalize("NFKC")
    .toLowerCase()
    .split(/\s+/)
    .filter((word) => word !== "");

/** A CIK by its number; otherwise a ticker that matches exactly, then names holding every word. */
export function matchCompanies(companies: SecCompany[], query: string): SecCompany[] {
  const asked = query.normalize("NFKC").trim();
  if (CIK_RE.test(asked)) return companies.filter((company) => Number(company.cik) === Number(asked));
  const ticker = asked.toUpperCase();
  const byTicker = companies.filter((company) => company.tickers.some((one) => one.toUpperCase() === ticker));
  const wanted = words(asked);
  const byName = companies.filter(
    (company) => !byTicker.includes(company) && wanted.length > 0 && wanted.every((word) => company.name.toLowerCase().includes(word)),
  );
  return [...byTicker, ...byName];
}

export interface SecFact {
  taxonomy: string;
  concept: string;
  label: string;
  unit: string;
  /** "" for a value at a point in time (a balance). */
  start: string;
  end: string;
  value: string;
  form: string;
  filed: string;
  accession: string;
}

export interface SecFacts {
  cik: string;
  name: string;
  facts: SecFact[];
}

const str = (value: unknown): string => (typeof value === "string" ? value.trim() : "");

const ANNUAL_FORMS = new Set(["10-K", "10-K/A", "20-F", "20-F/A", "40-F", "40-F/A"]);
const DAY_MS = 24 * 60 * 60 * 1000;
const MIN_YEAR_DAYS = 330;
const MAX_YEAR_DAYS = 380;

const spanDays = (start: string, end: string): number => (Date.parse(end) - Date.parse(start)) / DAY_MS;

/** A whole fiscal year's value, or a balance, from an annual report; a quarter a 10-K also lists is not one. */
function isAnnual(entry: Record<string, unknown>): boolean {
  if (!ANNUAL_FORMS.has(str(entry.form)) || str(entry.fp) !== "FY") return false;
  const start = str(entry.start);
  if (start === "") return true;
  const days = spanDays(start, str(entry.end));
  return days >= MIN_YEAR_DAYS && days <= MAX_YEAR_DAYS;
}

function conceptFacts(taxonomy: string, concept: string, detail: Record<string, unknown>): SecFact[] {
  const units = isRecord(detail.units) ? Object.entries(detail.units) : [];
  return units.flatMap(([unit, entries]) =>
    (Array.isArray(entries) ? entries.filter(isRecord) : [])
      .filter((entry) => isAnnual(entry) && (typeof entry.val === "number" || typeof entry.val === "string") && str(entry.end) !== "")
      .map((entry) => ({
        taxonomy,
        concept,
        label: str(detail.label),
        unit,
        start: str(entry.start),
        end: str(entry.end),
        value: String(entry.val),
        form: str(entry.form),
        filed: str(entry.filed),
        accession: str(entry.accn),
      })),
  );
}

const periodKey = (fact: SecFact): string => [fact.taxonomy, fact.concept, fact.unit, fact.start, fact.end].join("|");

/** One value per concept, unit and period: the one filed last, so an amendment replaces what it corrects. */
function latestPerPeriod(facts: SecFact[]): SecFact[] {
  const kept = new Map<string, SecFact>();
  facts.forEach((fact) => {
    const known = kept.get(periodKey(fact));
    if (!known || fact.filed > known.filed) kept.set(periodKey(fact), fact);
  });
  return [...kept.values()].sort(
    (a, b) => a.taxonomy.localeCompare(b.taxonomy) || a.concept.localeCompare(b.concept) || a.unit.localeCompare(b.unit) || a.end.localeCompare(b.end),
  );
}

/** Every annual value a company's XBRL facts hold, one per concept, unit and period. */
export function parseCompanyFacts(answer: unknown): SecFacts | null {
  if (!isRecord(answer) || !isRecord(answer.facts)) return null;
  const all = Object.entries(answer.facts).flatMap(([taxonomy, concepts]) =>
    isRecord(concepts) ? Object.entries(concepts).flatMap(([concept, detail]) => (isRecord(detail) ? conceptFacts(taxonomy, concept, detail) : [])) : [],
  );
  const cik = typeof answer.cik === "number" || typeof answer.cik === "string" ? String(answer.cik) : "";
  return { cik, name: str(answer.entityName), facts: latestPerPeriod(all) };
}

export const inYears = (facts: SecFact[], years: [number, number] | null): SecFact[] =>
  years ? facts.filter((fact) => Number(fact.end.slice(0, 4)) >= years[0] && Number(fact.end.slice(0, 4)) <= years[1]) : facts;

interface KeyFigure {
  metric: string;
  /** "taxonomy:concept", in the order to try: a company changes tags over the years. */
  concepts: readonly string[];
}

export const KEY_FIGURES: readonly KeyFigure[] = [
  {
    metric: "Revenue",
    concepts: ["us-gaap:Revenues", "us-gaap:RevenueFromContractWithCustomerExcludingAssessedTax", "us-gaap:SalesRevenueNet", "ifrs-full:Revenue"],
  },
  { metric: "Operating income", concepts: ["us-gaap:OperatingIncomeLoss", "ifrs-full:ProfitLossFromOperatingActivities"] },
  { metric: "Net income", concepts: ["us-gaap:NetIncomeLoss", "ifrs-full:ProfitLoss"] },
  { metric: "Total assets", concepts: ["us-gaap:Assets", "ifrs-full:Assets"] },
  { metric: "Total liabilities", concepts: ["us-gaap:Liabilities", "ifrs-full:Liabilities"] },
  { metric: "Stockholders' equity", concepts: ["us-gaap:StockholdersEquity", "ifrs-full:Equity"] },
  { metric: "Cash and cash equivalents", concepts: ["us-gaap:CashAndCashEquivalentsAtCarryingValue", "ifrs-full:CashAndCashEquivalents"] },
  { metric: "Operating cash flow", concepts: ["us-gaap:NetCashProvidedByUsedInOperatingActivities", "ifrs-full:CashFlowsFromUsedInOperatingActivities"] },
  { metric: "Diluted EPS", concepts: ["us-gaap:EarningsPerShareDiluted", "ifrs-full:DilutedEarningsLossPerShare"] },
];

export const KEY_FIGURES_HEADER = ["metric", "period_end", "value", "unit", "concept", "form", "filed"];
export const FACTS_HEADER = ["taxonomy", "concept", "label", "unit", "period_start", "period_end", "value", "form", "filed", "accession"];

const qualified = (fact: SecFact): string => `${fact.taxonomy}:${fact.concept}`;

/** For each metric and fiscal year end, the value of the first tag in its list that has one. */
function keyFigureFacts(figure: KeyFigure, facts: SecFact[]): SecFact[] {
  const chosen = new Map<string, SecFact>();
  figure.concepts.forEach((concept) =>
    facts.filter((fact) => qualified(fact) === concept && !chosen.has(fact.end)).forEach((fact) => chosen.set(fact.end, fact)),
  );
  return [...chosen.values()].sort((a, b) => a.end.localeCompare(b.end));
}

export const keyFigureRows = (facts: SecFact[]): string[][] =>
  KEY_FIGURES.flatMap((figure) =>
    keyFigureFacts(figure, facts).map((fact) => [figure.metric, fact.end, fact.value, fact.unit, qualified(fact), fact.form, fact.filed]),
  );

export const factRows = (facts: SecFact[]): string[][] =>
  facts.map((fact) => [fact.taxonomy, fact.concept, fact.label, fact.unit, fact.start, fact.end, fact.value, fact.form, fact.filed, fact.accession]);
