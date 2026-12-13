// How the Automations screen words a schedule and a time (#4014).
import type { Translate } from "../../i18n/translate";
import type { SchedulerSchedule } from "../../../common/schedulerTasks";
import { dailyInstant, describeSchedule } from "../../composables/automationRows";

const CLOCK_FORMAT: Intl.DateTimeFormatOptions = { hour: "2-digit", minute: "2-digit", hourCycle: "h23" };
const MOMENT_FORMAT: Intl.DateTimeFormatOptions = { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" };

/** "Every 1 hour", "Daily at 05:00" — a daily time in the viewer's zone, though it is stored in UTC. */
export function formatSchedule(schedule: SchedulerSchedule | null, t: Translate, locale: string, now: Date): string {
  const described = describeSchedule(schedule);
  if (described.type === "interval") return t(`automationsView.schedule.every.${described.unit}`, { count: described.amount });
  if (described.type === "unknown") return t("automationsView.schedule.unknown", {});
  const local = dailyInstant(described.utcHour, described.utcMinute, now).toLocaleTimeString(locale, CLOCK_FORMAT);
  return t("automationsView.schedule.daily", { time: local });
}

/** A run time, short, in the viewer's zone. Empty for an unreadable one. */
export function formatMoment(iso: string | null, locale: string): string {
  if (iso === null) return "";
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? "" : new Date(ms).toLocaleString(locale, MOMENT_FORMAT);
}

const MS_PER_SECOND = 1000;
const SECONDS_PER_MINUTE = 60;

/** How long a run took: "850ms", "12s", "3m 4s". */
export function formatDuration(durationMs: number): string {
  if (durationMs < MS_PER_SECOND) return `${Math.max(0, Math.round(durationMs))}ms`;
  const seconds = Math.round(durationMs / MS_PER_SECOND);
  if (seconds < SECONDS_PER_MINUTE) return `${seconds}s`;
  return `${Math.floor(seconds / SECONDS_PER_MINUTE)}m ${seconds % SECONDS_PER_MINUTE}s`;
}
