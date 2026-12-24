import { setAutoDirIcon } from "./autoDirIcon";
import { setPrWorkdirFooter } from "./prWorkdirFooter";
import { setAppendSystemPrompt } from "./appendSystemPrompt";
import { setDecisionDigest } from "./decisionDigest";
import { setWorklogEnabled, setWorklogIntervalHours } from "./worklog";
import { setFeedRefreshEnabled, setCalendarSyncEnabled, setRepoInsightsRefreshEnabled } from "./systemTasks";
import { setSessionIdleReapDays, setSessionReapIntervalHours } from "./sessionReap";
import { setHeaderConfigSummary } from "./headerConfigSummary";
import { setGlobalHeaderChips } from "./headerChipsConfig";
import { setGlobalHeaderButtons } from "./headerButtonsConfig";

// The settings this browser only DISPLAYS — the server is what acts on each of them. They still
// have to be adopted, because Settings shows and writes them; before there were controls, nothing
// on this side had a reason to know their values.
export function adoptServerSideSettings(c: Record<string, unknown>): void {
  setHeaderConfigSummary(c);
  setGlobalHeaderChips(c.chips);
  setGlobalHeaderButtons(c.buttons);
  setAutoDirIcon(c.autoDirIcon);
  setPrWorkdirFooter(c.prWorkdirFooter);
  setAppendSystemPrompt(c.appendSystemPrompt);
  setDecisionDigest(c.decisionDigest);
  setWorklogEnabled(c.worklogEnabled);
  setWorklogIntervalHours(c.worklogIntervalHours);
  setFeedRefreshEnabled(c.feedRefreshEnabled);
  setCalendarSyncEnabled(c.calendarSyncEnabled);
  setRepoInsightsRefreshEnabled(c.repoInsightsRefreshEnabled);
  setSessionIdleReapDays(c.sessionIdleReapDays);
  setSessionReapIntervalHours(c.sessionReapIntervalHours);
}
