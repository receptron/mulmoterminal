// The outside data sources whose API keys Settings can hold (#3984). Read by the server, which
// stores and resolves the keys, and by the Settings section, which lists them — one list, so a
// source added here appears in both.

export interface DataSource {
  id: string;
  /** The environment variable that, when set, wins over a key saved in Settings. */
  envVar: string;
  /** Where to register for a key. */
  signupUrl: string;
}

export const DATA_SOURCES = [
  { id: "estat", envVar: "ESTAT_APP_ID", signupUrl: "https://www.e-stat.go.jp/api/" },
  { id: "edinet", envVar: "EDINET_API_KEY", signupUrl: "https://disclosure2dl.edinet-fsa.go.jp/guide/static/disclosure/WZEK0110.html" },
  { id: "gbiz", envVar: "GBIZINFO_API_TOKEN", signupUrl: "https://info.gbiz.go.jp/hojin/various_registration/form" },
  { id: "fred", envVar: "FRED_API_KEY", signupUrl: "https://fredaccount.stlouisfed.org/apikeys" },
] as const satisfies readonly DataSource[];

export type DataSourceId = (typeof DATA_SOURCES)[number]["id"];

export const isDataSourceId = (value: unknown): value is DataSourceId => DATA_SOURCES.some((source) => source.id === value);
