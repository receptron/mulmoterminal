// `gh` as the Insights readers call it: a longer timeout than the default, and a bounded error sentence.
import { GH_MISSING_STDERR } from "./gh.js";
import { spawnCollect, type SpawnResult } from "./spawn-collect.js";

const GH_TIMEOUT_MS = 90_000;
const STDERR_LIMIT = 300;

export const insightsGh = (args: string[]): Promise<SpawnResult> => spawnCollect("gh", args, { errorStderr: GH_MISSING_STDERR, timeoutMs: GH_TIMEOUT_MS });

/** What to say when `gh` could not read `what`: its own words, or a sentence of ours when it gave none. */
export const insightsGhError = (stderr: string, what: string): string => (stderr.trim() || `gh could not read ${what}`).slice(0, STDERR_LIMIT);
