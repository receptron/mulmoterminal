import { isRecord } from "./isRecord.js";

/** A package published on npm, and its page on npmjs.com. */
export interface NpmPackage {
  name: string;
  url: string;
}

export const NPM_PAGE_PREFIX = "https://www.npmjs.com/package/";

export const isNpmPackage = (value: unknown): value is NpmPackage =>
  isRecord(value) && typeof value.name === "string" && typeof value.url === "string" && value.url.startsWith(NPM_PAGE_PREFIX);
