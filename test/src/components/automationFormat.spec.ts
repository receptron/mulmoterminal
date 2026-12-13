// How the Automations screen words a schedule, a moment and a duration (#4014).
import { describe, it, expect } from "vitest";
import { formatDuration, formatMoment, formatSchedule } from "../../../src/components/automations/automationFormat";

const t = (key: string, named: Record<string, unknown>): string => `${key}${JSON.stringify(named)}`;
const NOW = new Date("2026-12-13T12:00:00.000Z");

describe("formatSchedule", () => {
  it("words an interval by its unit", () => {
    expect(formatSchedule({ type: "interval", intervalMs: 3_600_000 }, t, "en", NOW)).toBe('automationsView.schedule.every.hour{"count":1}');
  });

  it("shows a daily UTC time in the viewer's zone", () => {
    const expected = new Date("2026-12-13T20:00:00.000Z").toLocaleTimeString("en", { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
    expect(formatSchedule({ type: "daily", time: "20:00" }, t, "en", NOW)).toBe(`automationsView.schedule.daily${JSON.stringify({ time: expected })}`);
  });

  it.each([null, { type: "daily", time: "25:00" } as const])("says so for a schedule it cannot read: %j", (schedule) => {
    expect(formatSchedule(schedule, t, "en", NOW)).toBe("automationsView.schedule.unknown{}");
  });
});

describe("formatMoment", () => {
  it.each([null, "", "not a date"])("is empty for %j", (iso) => {
    expect(formatMoment(iso, "en")).toBe("");
  });

  it("formats a real time", () => {
    expect(formatMoment("2026-12-13T20:00:00.000Z", "en")).not.toBe("");
  });
});

describe("formatDuration", () => {
  it.each([
    [0, "0ms"],
    [-3, "0ms"],
    [850, "850ms"],
    [999, "999ms"],
    [1_000, "1s"],
    [59_400, "59s"],
    [59_600, "1m 0s"],
    [184_000, "3m 4s"],
  ])("%i ms reads %s", (ms, text) => {
    expect(formatDuration(ms)).toBe(text);
  });
});
