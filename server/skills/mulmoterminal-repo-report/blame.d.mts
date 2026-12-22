import type { LineHistory } from "./repairs.mjs";
import type { PullRequest } from "./turns.mjs";

export interface ReadReplacedLines {
  repo: string;
  prs: readonly Pick<PullRequest, "number" | "mergedAt" | "baseId" | "headId">[];
  signal?: AbortSignal;
  gh?: (args: string[], signal?: AbortSignal) => Promise<string>;
}
export function readReplacedLines(asked: ReadReplacedLines): Promise<LineHistory>;
