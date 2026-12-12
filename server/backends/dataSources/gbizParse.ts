// gBizINFO's answers as importData uses them, pure: a search's candidates, the refusal an answer
// explains, and the tables a company's record becomes. Field names and labels follow the API's own
// specification (https://api.info.gbiz.go.jp/hojin/v3/api-docs).
import { isRecord } from "../../../common/isRecord.js";
import type { Parsed } from "./parsed.js";

export const GBIZ_API = "https://api.info.gbiz.go.jp/hojin";
export const GBIZ_TOKEN_HEADER = "X-hojinInfo-api-token";
export const GBIZ_CREDIT = "『Gビズインフォ』（経済産業省）（https://info.gbiz.go.jp/）を加工して作成";
export const MAX_CANDIDATES = 30;
export const CORPORATE_NUMBER_RE = /^\d{13}$/;
const MAX_QUERY_NAME_CHARS = 100;

export type GbizQuery = { corporate_number: string } | { name: string };

/** Thirteen digits are a corporate number; anything else a part of a company's name. */
export function parseGbizQuery(query: string): GbizQuery | null {
  const words = query.normalize("NFKC").trim();
  if (words === "" || words.length > MAX_QUERY_NAME_CHARS) return null;
  return CORPORATE_NUMBER_RE.test(words) ? { corporate_number: words } : { name: words };
}

/** A value as one cell: numbers and text as written, a list joined, a nested record by its values. */
export function cell(value: unknown): string {
  if (typeof value === "string") return value.trim();
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (Array.isArray(value))
    return value
      .map(cell)
      .filter((part) => part !== "")
      .join("; ");
  if (isRecord(value))
    return Object.values(value)
      .map(cell)
      .filter((part) => part !== "")
      .join(" ");
  return "";
}

const infosOf = (answer: unknown): unknown[] => (isRecord(answer) && Array.isArray(answer["hojin-infos"]) ? answer["hojin-infos"] : []);

/** The explanation gBizINFO gives with an answer that is not data: its message and each error's item and message. */
export function refusalOf(answer: unknown, status: number): string | null {
  const errors = isRecord(answer) && Array.isArray(answer.errors) ? answer.errors.filter(isRecord) : [];
  if (status === 200 && errors.length === 0) return null;
  const message = isRecord(answer) ? cell(answer.message) : "";
  const details = errors.map((error) => [cell(error.item), cell(error.message)].filter((part) => part !== "").join(": "));
  const told = [message, ...details].filter((part) => part !== "").join("; ");
  const said = `gBizINFO refused the request (status ${status})`;
  return told ? `${said}: ${told}` : said;
}

export interface GbizCompany {
  corporateNumber: string;
  name: string;
  location: string;
  status: string;
  updateDate: string;
}

export function parseCompanies(answer: unknown): GbizCompany[] {
  return infosOf(answer)
    .filter(isRecord)
    .map((info) => ({
      corporateNumber: cell(info.corporate_number),
      name: cell(info.name),
      location: cell(info.location),
      status: cell(info.status),
      updateDate: cell(info.update_date),
    }))
    .filter((company) => CORPORATE_NUMBER_RE.test(company.corporateNumber));
}

/** The one company a per-company answer is about, or null when it holds none. */
export function hojinOf(answer: unknown): Record<string, unknown> | null {
  const first = infosOf(answer)[0];
  return isRecord(first) ? first : null;
}

type Labels = readonly (readonly [field: string, label: string])[];

const BASIC_FIELDS: Labels = [
  ["corporate_number", "法人番号"],
  ["name", "法人名"],
  ["kana", "法人名フリガナ"],
  ["name_en", "法人名英語"],
  ["kind", "法人種別"],
  ["location", "本社所在地"],
  ["postal_code", "郵便番号"],
  ["representative_name", "代表者名"],
  ["date_of_establishment", "設立年月日"],
  ["founding_year", "創業年"],
  ["capital_stock", "資本金"],
  ["employee_number", "従業員数"],
  ["company_size_male", "企業規模詳細(男性)"],
  ["company_size_female", "企業規模詳細(女性)"],
  ["industry", "業種"],
  ["business_items", "営業品目リスト"],
  ["business_summary", "事業概要"],
  ["company_url", "企業ホームページ"],
  ["qualification_grade", "全省庁統一資格の資格等級"],
  ["status", "ステータス"],
  ["close_date", "登記記録の閉鎖等年月日"],
  ["close_cause", "登記記録の閉鎖等の事由"],
  ["update_date", "更新年月日"],
];

const WORKPLACE_PARTS: readonly (readonly [part: string, fields: Labels])[] = [
  [
    "base_infos",
    [
      ["average_age", "従業員の平均年齢"],
      ["average_continuous_service_years", "正社員の平均継続勤務年数"],
      ["average_continuous_service_years_Male", "平均継続勤務年数-男性"],
      ["average_continuous_service_years_Female", "平均継続勤務年数-女性"],
      ["average_continuous_service_years_type", "平均継続勤務年数-範囲"],
      ["month_average_predetermined_overtime_hours", "月平均所定外労働時間"],
    ],
  ],
  [
    "women_activity_infos",
    [
      ["female_workers_proportion", "労働者に占める女性労働者の割合"],
      ["female_workers_proportion_type", "労働者に占める女性労働者の割合-範囲"],
      ["female_share_of_manager", "女性管理職人数"],
      ["gender_total_of_manager", "管理職全体人数（男女計）"],
      ["female_share_of_officers", "女性役員人数"],
      ["gender_total_of_officers", "役員全体人数（男女計）"],
    ],
  ],
  [
    "compatibility_of_childcare_and_work",
    [
      ["number_of_paternity_leave", "育児休業対象者数（男性）"],
      ["number_of_maternity_leave", "育児休業対象者数（女性）"],
      ["paternity_leave_acquisition_num", "育児休業取得者数（男性）"],
      ["maternity_leave_acquisition_num", "育児休業取得者数（女性）"],
    ],
  ],
];

const labelled = (section: string, record: Record<string, unknown>, fields: Labels): string[][] =>
  fields.map(([field, label]) => [section, label, cell(record[field])]).filter((row) => row[2] !== "");

export const OVERVIEW_HEADER = ["区分", "項目", "値"];

/** The company's basic facts and its workplace figures, one item per row. */
export function overviewRows(basic: Record<string, unknown>, workplace: Record<string, unknown> | null): string[][] {
  const info = workplace && isRecord(workplace.workplace_info) ? workplace.workplace_info : null;
  const workplaceRows = WORKPLACE_PARTS.flatMap(([part, fields]) => (info && isRecord(info[part]) ? labelled("職場情報", info[part], fields) : []));
  return [...labelled("基本情報", basic, BASIC_FIELDS), ...workplaceRows];
}

const FINANCE_FIELDS: Labels = [
  ["net_sales_summary_of_business_results", "売上高"],
  ["operating_revenue1_summary_of_business_results", "営業収益"],
  ["operating_revenue2_summary_of_business_results", "営業収入"],
  ["gross_operating_revenue_summary_of_business_results", "営業総収入"],
  ["ordinary_income_summary_of_business_results", "経常収益"],
  ["net_premiums_written_summary_of_business_results_ins", "正味収入保険料"],
  ["ordinary_income_loss_summary_of_business_results", "経常利益又は経常損失(△)"],
  ["net_income_loss_summary_of_business_results", "当期純利益又は当期純損失(△)"],
  ["capital_stock_summary_of_business_results", "資本金"],
  ["net_assets_summary_of_business_results", "純資産額"],
  ["total_assets_summary_of_business_results", "総資産額"],
  ["number_of_employees", "従業員数"],
];

export const FINANCE_HEADER = ["回次", "項目", "値", "単位"];
export const SHAREHOLDERS_HEADER = ["氏名又は名称", "発行済株式総数に対する所有株式数の割合"];

const financeOf = (record: Record<string, unknown> | null): Record<string, unknown> | null => (record && isRecord(record.finance) ? record.finance : null);

/** The key figures by period, one figure per row with its unit, as the API states them. */
export function financeRows(record: Record<string, unknown> | null): string[][] {
  const finance = financeOf(record);
  const periods = finance && Array.isArray(finance.management_index) ? finance.management_index.filter(isRecord) : [];
  return periods.flatMap((period) =>
    FINANCE_FIELDS.map(([field, label]) => [cell(period.period), label, cell(period[field]), cell(period[`${field}_unit_ref`])]).filter((row) => row[2] !== ""),
  );
}

export function shareholderRows(record: Record<string, unknown> | null): string[][] {
  const finance = financeOf(record);
  const holders = finance && Array.isArray(finance.major_shareholders) ? finance.major_shareholders.filter(isRecord) : [];
  return holders.map((holder) => [cell(holder.name_major_shareholders), cell(holder.shareholding_ratio)]);
}

/** A part of a company's record that is a list of entries, saved one entry per row. */
export interface GbizList {
  /** The API's path segment and the record's key for this list. */
  key: "subsidy" | "procurement" | "patent" | "certification" | "commendation";
  about: string;
  fields: Labels;
}

export const GBIZ_LISTS: readonly GbizList[] = [
  {
    key: "subsidy",
    about: "subsidies granted (補助金情報)",
    fields: [
      ["title", "補助金等"],
      ["amount", "金額"],
      ["date_of_approval", "認定日"],
      ["government_departments", "府省"],
      ["target", "対象"],
    ],
  },
  {
    key: "procurement",
    about: "government procurement won (調達情報)",
    fields: [
      ["title", "事業名"],
      ["amount", "金額"],
      ["date_of_order", "受注日"],
      ["government_departments", "府省"],
      ["note", "備考"],
    ],
  },
  {
    key: "patent",
    about: "patents, designs and trademarks (特許情報)",
    fields: [
      ["patent_type", "特許/意匠/商標"],
      ["registration_number", "登録番号"],
      ["title", "名称"],
      ["application_date", "出願年月日"],
      ["classifications", "分類"],
      ["url", "文献固定アドレス"],
    ],
  },
  {
    key: "certification",
    about: "notifications and certifications (届出・認定情報)",
    fields: [
      ["title", "届出認定等"],
      ["target", "対象"],
      ["date_of_approval", "認定日"],
      ["government_departments", "府省"],
      ["category", "部門"],
    ],
  },
  {
    key: "commendation",
    about: "commendations (表彰情報)",
    fields: [
      ["title", "表彰名"],
      ["target", "受賞対象"],
      ["date_of_commendation", "年月日"],
      ["government_departments", "府省"],
      ["category", "部門"],
      ["note", "備考"],
    ],
  },
];

export const listHeader = (list: GbizList): string[] => [...list.fields.map(([, label]) => label), "出典元"];

const sourceOf = (entry: Record<string, unknown>): string => (isRecord(entry["meta-data"]) ? cell(entry["meta-data"].source) : "");

export function listRows(list: GbizList, record: Record<string, unknown> | null): string[][] {
  const value = record ? record[list.key] : undefined;
  const entries = Array.isArray(value) ? value.filter(isRecord) : [];
  return entries.map((entry) => [...list.fields.map(([field]) => cell(entry[field])), sourceOf(entry)]);
}

/** A per-company answer as data: the company's record, or why there is none. */
export function recordOf(answer: unknown, status: number): Parsed<Record<string, unknown> | null> {
  const refusal = refusalOf(answer, status);
  return refusal ? { ok: false, error: refusal } : { ok: true, value: hojinOf(answer) };
}
