// What importData asks of one data source. The tool owns the arguments, the key and the files; a
// source turns a search into the sentences the agent reads, and a fetch into tables to save.
import type { Parsed } from "./parsed.js";

export interface DatasetTable {
  /** Added to the file name after the id; "" for none. */
  suffix: string;
  /** What this table is, when there is more than one ("every item in the filing"). */
  about: string;
  header: string[];
  rows: string[][];
}

export interface Dataset {
  /** The first is the one to show; any others are saved beside it. */
  tables: DatasetTable[];
  /** Said after the saved files: what the data is, when it was fetched, its caveats, and the credit. */
  describe: (fetchedAt: Date) => string[];
}

export interface DataSourceAdapter {
  search: (key: string, query: string, period: string | undefined) => Promise<Parsed<string>>;
  /** `period` is passed only to a source whose fetch takes one (see the tool's rules). */
  fetchDataset: (key: string, id: string, period?: string) => Promise<Parsed<Dataset>>;
}
