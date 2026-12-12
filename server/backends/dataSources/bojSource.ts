// The Bank of Japan as importData sees it: a search without a database lists the databases to
// choose from, and with one lists the series its words fit; a fetch saves the chosen series as
// one long table. No key: the tool passes "".
import type { Parsed } from "./parsed.js";
import type { DataSourceAdapter, Dataset } from "./sourceAdapter.js";
import {
  BOJ_CREDIT,
  BOJ_DATABASES,
  BOJ_TABLE_HEADER,
  bojRows,
  databasesFor,
  formatPeriod,
  parseBojId,
  parseBojQuery,
  parseYears,
  type BojDatabase,
  type BojSeries,
  type BojSeriesData,
  type MetadataMatches,
} from "./bojParse.js";
import { fetchBoj, searchBoj, type BojFetch } from "./bojClient.js";

export function databasesMessage(databases: readonly BojDatabase[], all: boolean): string {
  const heading = all
    ? "Name a database first: search again with its code and words, e.g. `FM08 ドル`. The Bank of Japan's databases:"
    : "These databases fit the words. Search again with one's code and words, e.g. `FM08 ドル`:";
  return [heading, ...databases.map((database) => `${database.db} | ${database.name}`)].join("\n");
}

const period = (series: BojSeries): string => `${formatPeriod(series.frequency, series.start) || "?"} to ${formatPeriod(series.frequency, series.end) || "?"}`;

const describeSeries = (db: string, series: BojSeries): string =>
  [`${db}'${series.code}`, series.name, series.unit || "-", series.frequency, period(series), `updated ${series.lastUpdate || "?"}`].join(" | ");

export function seriesMessage(database: BojDatabase, words: string[], found: MetadataMatches): string {
  if (found.total === 0) return `No series in ${database.db} (${database.name}) fits "${words.join(" ")}". Try other words, or another database.`;
  const more = found.total > found.matches.length ? ` ${found.total} fit; the first ${found.matches.length} are listed — add words to narrow.` : "";
  return [
    `Series in ${database.db} (${database.name}).${more} Show them to the user to choose from. To fetch, pass the id as tableId; several series of one database and one frequency may be joined with commas (FM08'FXERD01,FXERD02). Columns: id | name | unit | frequency | period | last update.`,
    ...found.matches.map((series) => describeSeries(database.db, series)),
  ].join("\n");
}

const seriesLine = (series: BojSeriesData): string =>
  `${series.code}: ${series.name} (${series.unit || "no unit"}, ${series.frequency}, last updated ${series.lastUpdate || "?"})`;

const yearsText = ([from, to]: [number, number]): string => (from === to ? String(from) : [from, to].join("-"));

export function bojDataset(fetched: BojFetch, years: [number, number] | null): Dataset {
  return {
    tables: [{ suffix: "", about: "", header: BOJ_TABLE_HEADER, rows: bojRows(fetched.series, years) }],
    describe: (fetchedAt) => [
      `Series from the Bank of Japan Time-Series Data Search (日本銀行時系列統計データ検索サイト), fetched ${fetchedAt.toISOString()}:`,
      ...fetched.series.map(seriesLine),
      "One row per series and period. A blank 値 is a value the Bank left missing; a daily series lists every calendar day, so a day without a figure (a weekend or holiday) is blank too.",
      ...(years ? [`Only ${yearsText(years)} was kept.`] : []),
      ...(fetched.partial ? ["Only part of the data was taken (too many points for one fetch): fetch fewer series or a shorter span."] : []),
      `Credit to show with the data: ${BOJ_CREDIT}`,
    ],
  };
}

export const bojSource: DataSourceAdapter = {
  search: async (_key, query): Promise<Parsed<string>> => {
    const { database, words } = parseBojQuery(query);
    if (!database) {
      const databases = databasesFor(words);
      return { ok: true, value: databasesMessage(databases, databases.length === BOJ_DATABASES.length) };
    }
    const found = await searchBoj(database.db, words);
    return found.ok ? { ok: true, value: seriesMessage(database, words, found.value) } : found;
  },
  fetchDataset: async (_key, id, period): Promise<Parsed<Dataset>> => {
    const bojId = parseBojId(id);
    if (!bojId) return { ok: false, error: `${id} is not a Bank of Japan series id` };
    const years = period === undefined ? null : parseYears(period);
    const fetched = await fetchBoj(bojId);
    return fetched.ok ? { ok: true, value: bojDataset(fetched.value, years) } : fetched;
  },
};
