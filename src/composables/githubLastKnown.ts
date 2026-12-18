// The GitHub screens' last answers, so coming back to one shows it at once while it reads again.
import type { RepoIssues, RepoPrs } from "../../common/ghItems";
import type { RepoBoard } from "../../common/githubBoard";
import type { InsightsReport, InsightsReposResponse } from "../../common/repoInsights";
import { createLastKnown } from "./lastKnown";

/** The key for the lists that are one answer for the whole page. */
export const WHOLE_LIST = "all";

export const lastGithubPrs = createLastKnown<RepoPrs[]>();
export const lastGithubIssues = createLastKnown<RepoIssues[]>();
export const lastGithubBoard = createLastKnown<RepoBoard[]>();
export const lastInsightsRepos = createLastKnown<InsightsReposResponse["repos"]>();
/** Per `owner/repo`; a stored null means the server has no report for it yet. */
export const lastInsightsReport = createLastKnown<InsightsReport | null>();
