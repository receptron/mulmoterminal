import { createGlobalFlag } from "./globalFlag";

// The built-in scheduled tasks that are otherwise always on: the hourly collection/feed refresh,
// the hourly Google Calendar sync (#2015) and the insights refresh (#4124).
//
// `true`, not `false`, is the default on ALL — they are existing behaviour, so a config file
// written before this must keep them running. Mirrors `sanitizeFeedRefreshEnabled` /
// `sanitizeCalendarSyncEnabled` on the server, which only an explicit `false` turns off.
//
// One module for these keys because they are one decision to the reader: someone opening this
// section is asking "which of the built-in tasks do I want", not about either one alone.
const feedRefresh = createGlobalFlag("feedRefreshEnabled", true);
const calendarSync = createGlobalFlag("calendarSyncEnabled", true);
// The six-hourly repository-insights refresh (#4124): on unless the config says false, as above.
const repoInsightsRefresh = createGlobalFlag("repoInsightsRefreshEnabled", true);

export const feedRefreshEnabled = feedRefresh.state;
export const setFeedRefreshEnabled = feedRefresh.set;
export const saveFeedRefreshEnabled = feedRefresh.save;

export const calendarSyncEnabled = calendarSync.state;
export const setCalendarSyncEnabled = calendarSync.set;
export const saveCalendarSyncEnabled = calendarSync.save;

export const repoInsightsRefreshEnabled = repoInsightsRefresh.state;
export const setRepoInsightsRefreshEnabled = repoInsightsRefresh.set;
export const saveRepoInsightsRefreshEnabled = repoInsightsRefresh.save;
