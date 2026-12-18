// The GitHub screens' last answers, so coming back to one shows it at once while it reads again.
import type { RepoIssues, RepoPrs } from "../../common/ghItems";
import type { RepoBoard } from "../../common/githubBoard";
import type { InsightsReport, InsightsReposResponse } from "../../common/repoInsights";
import { createLastKnown, type LastKnown } from "./lastKnown";

/** The key for the lists that are one answer for the whole page. */
export const WHOLE_LIST = "all";

export type NewestLastKnown<T> = Pick<LastKnown<T>, "get" | "setterFor">;

/** A store where a read started earlier never replaces one started later: each visit mounts the
 *  screen afresh, so two visits' reads can answer out of order. */
export function newestWins<T>(store: LastKnown<T>): NewestLastKnown<T> {
  let started = 0;
  const written = new Map<string, number>();
  return {
    get: store.get,
    setterFor(key) {
      started += 1;
      const sequence = started;
      const set = store.setterFor(key);
      return (value) => {
        if ((written.get(key) ?? 0) > sequence) return;
        written.set(key, sequence);
        set(value);
      };
    },
  };
}

export const lastGithubPrs = newestWins(createLastKnown<RepoPrs[]>());
export const lastGithubIssues = newestWins(createLastKnown<RepoIssues[]>());
/** Stored without its cells: a terminal closed while the board was not showing would otherwise come back. */
export const lastGithubBoard = newestWins(createLastKnown<RepoBoard[]>());
export const lastInsightsRepos = newestWins(createLastKnown<InsightsReposResponse["repos"]>());
/** Per repository identity; a stored null means the server has no report for it yet. */
export const lastInsightsReport = newestWins(createLastKnown<InsightsReport | null>());

/** The board as it is remembered: its cards and rows with no live cells on them. */
export const withoutCells = (repos: readonly RepoBoard[]): RepoBoard[] =>
  repos.map(({ mainlineCells: _mainline, ...repo }) => ({ ...repo, ...(repo.cards ? { cards: repo.cards.map((card) => ({ ...card, cells: [] })) } : {}) }));
