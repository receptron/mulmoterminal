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
/** Fields of a pull request in a GraphQL query, for `isMarkedBug`. */
export const BUG_MARKS: string;
interface Labelled {
  labels: { nodes: { name: string }[] };
}
export function isMarkedBug(node: Labelled & { closingIssuesReferences: { nodes: Labelled[] } }): boolean;
export function callGh(args: string[], signal?: AbortSignal): Promise<string>;
export function explained(err: Error & { code?: string; stderr?: string }, repo: string): Error;
