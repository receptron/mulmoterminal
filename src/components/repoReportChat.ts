// The bottleneck report of one repository (#4204): a chat seeded with the bundled skill and the repo.
import type { BundledSkillName } from "../../common/bundledSkills";
import { isGithubRepoName } from "../../common/repoInsights";
import { launchAgent, startCollectionChat, type SpawnedChat } from "../composables/useChatLauncher";
import { skillSeed } from "./skillSeed";

export const REPO_REPORT_SKILL: BundledSkillName = "mulmoterminal-repo-report";

/** In the workspace, where the report has a Canvas to open in. Null when nothing was started. The name
 *  comes from the address bar and ends up in a prompt, so only a plain owner/repo goes through. */
export const openRepoReportChat = async (repo: string): Promise<SpawnedChat | null> =>
  isGithubRepoName(repo) ? startCollectionChat(`${skillSeed(REPO_REPORT_SKILL, launchAgent.value)} ${repo}`, { project: null }) : null;
