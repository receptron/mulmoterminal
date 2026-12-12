// The corporate-number Web-API as importData sees it: a search lists the corporations a name (or a
// corporate number) finds; a fetch saves up to ten corporations' published records with their
// whole change history, one row per record.
import type { Parsed } from "./parsed.js";
import type { DataSourceAdapter, Dataset } from "./sourceAdapter.js";
import {
  HOUJIN_CREDIT,
  HOUJIN_TABLE_HEADER,
  MAX_CANDIDATES,
  addressOf,
  at,
  closedText,
  houjinRows,
  isCorporateNumber,
  kindName,
  parseCorporateNumbers,
  parseHoujinName,
  type HoujinAnswer,
  type HoujinRecord,
} from "./houjinParse.js";
import { fetchHoujinNumbers, searchHoujinByName } from "./houjinClient.js";

const describeCandidate = (record: HoujinRecord): string =>
  [at(record, "corporateNumber"), at(record, "name"), addressOf(record) || "-", kindName(at(record, "kind")), closedText(record) || "-"].join(" | ");

export function candidatesMessage(answer: HoujinAnswer, query: string): string {
  if (answer.records.length === 0)
    return `No corporation with a published corporate number fits "${query}". Try a shorter part of the name, or the corporate number.`;
  const shown = answer.records.slice(0, MAX_CANDIDATES);
  const total = Math.max(answer.total, answer.records.length);
  const more = total > shown.length ? ` ${total} fit; the first ${shown.length} are listed — add more of the name.` : "";
  return [
    `Corporations that fit "${query}".${more} Show them to the user and ask which; then fetch with the corporate number as tableId (up to 10, comma-separated). Columns: corporate number | name | address | kind | registration closed (date and cause, or -).`,
    ...shown.map(describeCandidate),
  ].join("\n");
}

export function houjinDataset(answer: HoujinAnswer, asked: string[]): Dataset {
  const found = new Set(answer.records.map((record) => at(record, "corporateNumber")));
  const missing = asked.filter((number) => !found.has(number));
  return {
    tables: [{ suffix: "", about: "", header: HOUJIN_TABLE_HEADER, rows: houjinRows(answer.records) }],
    describe: (fetchedAt) => [
      `Published corporate-number records for ${asked.join(", ")} from the National Tax Agency's Web-API, fetched ${fetchedAt.toISOString()} (the agency's data as of ${answer.lastUpdate}).`,
      "Every change is a row: 最新 marks the current record and 過去 an earlier one; 処理区分 says what changed and 変更年月日 when.",
      ...(missing.length > 0 ? [`No record came back for ${missing.join(", ")}.`] : []),
      `Credit to show with the data: ${HOUJIN_CREDIT}`,
    ],
  };
}

const searchBy = (key: string, query: string): Promise<Parsed<HoujinAnswer>> | null => {
  if (isCorporateNumber(query)) return fetchHoujinNumbers(key, [query], false);
  const name = parseHoujinName(query);
  return name === null ? null : searchHoujinByName(key, name);
};

export const houjinSource: DataSourceAdapter = {
  search: async (key, query): Promise<Parsed<string>> => {
    const asked = query.trim();
    const pending = searchBy(key, asked);
    if (!pending) return { ok: false, error: "search needs part of a corporation's name (up to 150 characters) or its 13-digit corporate number" };
    const answer = await pending;
    return answer.ok ? { ok: true, value: candidatesMessage(answer.value, asked) } : answer;
  },
  fetchDataset: async (key, id): Promise<Parsed<Dataset>> => {
    const numbers = parseCorporateNumbers(id);
    if (!numbers) return { ok: false, error: `${id} is not up to 10 corporate numbers (13 digits with a valid check digit), comma-separated` };
    const answer = await fetchHoujinNumbers(key, numbers, true);
    return answer.ok ? { ok: true, value: houjinDataset(answer.value, numbers) } : answer;
  },
};
