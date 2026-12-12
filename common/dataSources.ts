// The outside data sources whose API keys Settings can hold (#3984). Read by the server, which
// stores and resolves the keys, and by the Settings section, which lists them — one list, so a
// source added here appears in both.

/** What the user saves for a source: an API key, or the contact email a source with no keys asks clients to send. */
export type DataSourceCredential = "key" | "contact";

export interface DataSource {
  id: string;
  credential: DataSourceCredential;
  /** The environment variable that, when set, wins over a key saved in Settings. */
  envVar: string;
  /** Where to register for a key, or where the source explains why it asks for a contact. */
  signupUrl: string;
}

export const DATA_SOURCES = [
  { id: "estat", credential: "key", envVar: "ESTAT_APP_ID", signupUrl: "https://www.e-stat.go.jp/api/" },
  { id: "edinet", credential: "key", envVar: "EDINET_API_KEY", signupUrl: "https://disclosure2dl.edinet-fsa.go.jp/guide/static/disclosure/WZEK0110.html" },
  { id: "gbiz", credential: "key", envVar: "GBIZINFO_API_TOKEN", signupUrl: "https://info.gbiz.go.jp/hojin/various_registration/form" },
  { id: "houjin", credential: "key", envVar: "HOUJIN_BANGOU_APP_ID", signupUrl: "https://www.houjin-bangou.nta.go.jp/webapi/" },
  { id: "fred", credential: "key", envVar: "FRED_API_KEY", signupUrl: "https://fredaccount.stlouisfed.org/apikeys" },
  { id: "sec", credential: "contact", envVar: "SEC_EDGAR_CONTACT", signupUrl: "https://www.sec.gov/os/accessing-edgar-data" },
] as const satisfies readonly DataSource[];

export type DataSourceId = (typeof DATA_SOURCES)[number]["id"];

export const isDataSourceId = (value: unknown): value is DataSourceId => DATA_SOURCES.some((source) => source.id === value);
