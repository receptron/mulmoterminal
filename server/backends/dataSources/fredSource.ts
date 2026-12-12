// FRED as importData sees it: a search lists the most popular series the words fit; a fetch saves
// the chosen series as one long table, with the notice FRED's terms ask for.
import type { Parsed } from "./parsed.js";
import type { DataSourceAdapter, Dataset } from "./sourceAdapter.js";
import {
  FRED_NOTICE,
  FRED_TABLE_HEADER,
  fredRows,
  parseFredIds,
  parseFredQuery,
  type FredSeries,
  type FredSeriesData,
  type FredSeriesList,
} from "./fredParse.js";
import { fetchFred, searchFred } from "./fredClient.js";
import { parseYears, yearsText } from "./years.js";

const COPYRIGHTED = "third-party copyright";

const describeSeries = (series: FredSeries): string =>
  [
    series.id,
    series.title,
    series.units || "-",
    series.frequency || "-",
    series.seasonalAdjustment || "-",
    `${series.start || "?"} to ${series.end || "?"}`,
    `updated ${series.lastUpdated || "?"}`,
    ...(series.copyrighted ? [COPYRIGHTED] : []),
  ].join(" | ");

export function seriesMessage(found: FredSeriesList, words: string): string {
  if (found.series.length === 0)
    return `No FRED series fits "${words}". FRED is searched in English: try other words (unemployment rate, 10-year treasury, CPI).`;
  const more = found.total > found.series.length ? ` ${found.total} fit; the ${found.series.length} most popular are listed — add words to narrow.` : "";
  return [
    `FRED series that fit "${words}".${more} Show them to the user to choose from. To fetch, pass the id as tableId; up to 10 ids may be joined with commas (UNRATE,CPIAUCSL). Columns: id | title | units | frequency | seasonal adjustment | period | last update.`,
    `A series marked "${COPYRIGHTED}" belongs to its source: FRED's terms ask for the owner's permission before using it beyond personal use.`,
    ...found.series.map(describeSeries),
  ].join("\n");
}

const seriesLine = ({ series }: FredSeriesData): string =>
  `${series.id}: ${series.title} (${series.units || "no unit"}, ${series.frequency || "?"}, ${series.seasonalAdjustment || "?"}, last updated ${series.lastUpdated || "?"})`;

function copyrightNote(fetched: FredSeriesData[]): string[] {
  const owned = fetched.filter(({ series }) => series.copyrighted).map(({ series }) => series.id);
  return owned.length === 0
    ? []
    : [`${owned.join(", ")} carry a third-party copyright: FRED's terms ask for the owner's permission before using them beyond personal use. Tell the user.`];
}

export function fredDataset(fetched: FredSeriesData[], years: [number, number] | null): Dataset {
  return {
    tables: [{ suffix: "", about: "", header: FRED_TABLE_HEADER, rows: fredRows(fetched) }],
    describe: (fetchedAt) => [
      `Series from FRED (Federal Reserve Bank of St. Louis), fetched ${fetchedAt.toISOString()}:`,
      ...fetched.map(seriesLine),
      "One row per series and date. A monthly, quarterly or annual date is the first day of its period (2024-01-01 is January 2024, or 2024 for an annual series); a weekly date is the day its week ends, as the frequency says (Weekly, Ending Saturday). A blank value is one FRED lists as missing.",
      ...(years ? [`Only ${yearsText(years)} was asked for.`] : []),
      ...copyrightNote(fetched),
      `Notice to show with the data: ${FRED_NOTICE}`,
    ],
  };
}

export const fredSource: DataSourceAdapter = {
  search: async (key, query): Promise<Parsed<string>> => {
    const words = parseFredQuery(query);
    if (!words) return { ok: false, error: "search needs words in English to look for in FRED's series" };
    const found = await searchFred(key, words);
    return found.ok ? { ok: true, value: seriesMessage(found.value, words) } : found;
  },
  fetchDataset: async (key, id, period): Promise<Parsed<Dataset>> => {
    const ids = parseFredIds(id);
    if (!ids) return { ok: false, error: `${id} is not up to 10 FRED series ids joined by commas` };
    const years = period === undefined ? null : parseYears(period);
    const fetched = await fetchFred(key, ids, years);
    return fetched.ok ? { ok: true, value: fredDataset(fetched.value, years) } : fetched;
  },
};
