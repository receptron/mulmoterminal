import { describe, it, expect } from "vitest";
import { emptyInsightsStore, type InsightsSyncStatus } from "../../../common/repoInsights";
import { buildInsightsReport } from "../../../common/repoInsightsReport";
import { INSIGHTS_SYNC_FRESH_MS, insightsSyncDue } from "../../../src/composables/insightsSyncDue";

const NOW_MS = Date.parse("2026-12-19T12:00:00Z");
const IDLE: InsightsSyncStatus = { state: "idle", error: null };
const reportSyncedAt = (syncedAt: string | null) => ({ ...buildInsightsReport(emptyInsightsStore("o/r"), new Date(NOW_MS)), syncedAt });
const ago = (ms: number): string => new Date(NOW_MS - ms).toISOString();

describe("insightsSyncDue", () => {
  it("syncs when there is no report, or it was never synced", () => {
    expect(insightsSyncDue(null, IDLE, NOW_MS)).toBe(true);
    expect(insightsSyncDue(reportSyncedAt(null), IDLE, NOW_MS)).toBe(true);
  });

  it("leaves a report synced within the window alone, up to its last millisecond", () => {
    [0, 1, 60_000, INSIGHTS_SYNC_FRESH_MS - 1].forEach((age) => expect(insightsSyncDue(reportSyncedAt(ago(age)), IDLE, NOW_MS), String(age)).toBe(false));
  });

  it("is a ten-minute window", () => {
    expect(insightsSyncDue(reportSyncedAt(ago(599_999)), IDLE, NOW_MS)).toBe(false);
    expect(insightsSyncDue(reportSyncedAt(ago(600_000)), IDLE, NOW_MS)).toBe(true);
  });

  it("syncs once the window has passed", () => {
    [INSIGHTS_SYNC_FRESH_MS, INSIGHTS_SYNC_FRESH_MS + 1, 24 * 60 * 60 * 1000].forEach((age) =>
      expect(insightsSyncDue(reportSyncedAt(ago(age)), IDLE, NOW_MS), String(age)).toBe(true),
    );
  });

  it("does not trust a time ahead of the clock, nor one it cannot read", () => {
    expect(insightsSyncDue(reportSyncedAt(ago(-1)), IDLE, NOW_MS)).toBe(true);
    ["", "yesterday", "2026-13-45T99:00:00Z"].forEach((bad) => expect(insightsSyncDue(reportSyncedAt(bad), IDLE, NOW_MS), bad).toBe(true));
  });

  it("starts nothing while a sync is already running, however old the report", () => {
    const syncing: InsightsSyncStatus = { state: "syncing", error: null };
    expect(insightsSyncDue(null, syncing, NOW_MS)).toBe(false);
    expect(insightsSyncDue(reportSyncedAt(ago(INSIGHTS_SYNC_FRESH_MS * 10)), syncing, NOW_MS)).toBe(false);
  });

  it("syncs again after a failed one, when the report is old enough", () => {
    const failed: InsightsSyncStatus = { state: "failed", error: "gh: rate limited" };
    expect(insightsSyncDue(reportSyncedAt(ago(INSIGHTS_SYNC_FRESH_MS)), failed, NOW_MS)).toBe(true);
    expect(insightsSyncDue(reportSyncedAt(ago(1)), failed, NOW_MS)).toBe(false);
  });
});
