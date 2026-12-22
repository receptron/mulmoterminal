import type { PullRequest } from "./turns.mjs";

export interface ReadPullRequests {
  repo: string;
  states: string[];
  since: number;
  until: number;
  isLive?: boolean;
  bots?: string[];
  max: number;
  signal?: AbortSignal;
  onPage?: (count: number) => void;
  gh?: (args: string[], signal?: AbortSignal) => Promise<string>;
}
export function pullRequestOf(node: unknown, bots?: string[]): PullRequest;
export function readPullRequests(asked: ReadPullRequests): Promise<{ prs: PullRequest[]; coveredSince: number; notRead: number }>;
