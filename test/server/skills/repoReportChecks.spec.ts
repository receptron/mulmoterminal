// @vitest-environment node
// Any check that ran for a while can keep a pull request waiting, whatever its result (#4204).
import { describe, expect, it } from "vitest";
import { figuresOf } from "../../../server/skills/mulmoterminal-repo-report/figures.mjs";
import { turnsOf } from "../../../server/skills/mulmoterminal-repo-report/turns.mjs";
import { check, h, HOUR, MINUTE, pr } from "../../helpers/repoReport";
import { seededRandom } from "../../helpers/seededRandom";

const window = { since: h(0), until: h(100) };

describe("the checks of a report", () => {
  it("leave a wait whole when the first of them starts long after the commit, and join it when soon", () => {
    const starting = (at: number): string[] =>
      turnsOf(pr({ commits: [{ id: "c", at: h(3), checks: [check(at, h(9))] }] }), h(100)).map(({ from, to, turn }) => `${turn} ${String((to - from) / HOUR)}`);
    expect(starting(h(8))).toEqual(["merge 8", "ci 1", "merge 1"]);
    expect(starting(h(3) + 5 * MINUTE)).toEqual(["merge 3", "ci 6", "merge 1"]);
    expect(starting(h(3) + 5 * MINUTE + 1)[0]).toMatch(/^merge 3\.08/);
  });

  it("counts a check that ended neutral in the runs, the lengths and what finished last, but not as passed or failed", () => {
    const neutral = check(h(0), h(3), { name: "review", passed: false });
    const [first, second] = figuresOf([pr({ commits: [{ id: "c", at: h(0), checks: [check(h(0), h(1)), neutral] }] })], window).checks;
    expect(first).toMatchObject({ name: "review", runs: 1, failureShare: null, finishedLast: 1, medianMinutes: 180, p90Minutes: 180 });
    expect(second).toMatchObject({ name: "test", runs: 1, failureShare: 0, finishedLast: 0 });
  });

  it("does not take a check GitHub gives no start for as one nobody waited for", () => {
    const status = check(h(0), h(3), { name: "outside", start: null });
    const commits = [{ id: "c", at: h(0), checks: [check(h(0), h(1)), status, check(h(0), h(2), { ...status, end: h(4), failed: true, passed: false })] }];
    const { checks, checkRuns } = figuresOf([pr({ commits })], window);
    expect(checkRuns).toEqual({ ended: 3, withoutStart: 2 });
    expect(checks).toMatchObject([
      { name: "test", runs: 1, finishedLast: 1 },
      { name: "outside", runs: 2, failureShare: 0.5, finishedLast: null, aloneHours: null, alonePrs: null, medianMinutes: null, p90Minutes: null },
    ]);
    const mixed = [{ id: "c", at: h(0), checks: [check(h(0), h(1)), check(h(0), h(0.5), { start: null })] }];
    expect(figuresOf([pr({ commits: mixed })], window).checks).toMatchObject([{ name: "test", runs: 2, finishedLast: 1, medianMinutes: 60 }]);
    expect(figuresOf([pr({ commits })], { since: h(3.5), until: h(100) }).checkRuns).toEqual({ ended: 1, withoutStart: 1 });
  });

  it("says a cancelled check finished last, and does not take it for a run of that length", () => {
    const cancelled = check(h(0), h(3), { passed: false, cancelled: true });
    const { checks } = figuresOf([pr({ commits: [{ id: "c", at: h(0), checks: [check(h(0), h(1)), cancelled] }] })], window);
    expect(checks).toMatchObject([{ name: "test", runs: 1, finishedLast: 1, medianMinutes: 60 }]);
  });

  it("finds a check that finished last for every CI turn that ended by itself, whatever the results", () => {
    const random = seededRandom(4205);
    const results = [{}, { passed: false }, { passed: false, failed: true }, { passed: false, cancelled: true }];
    Array.from({ length: 200 }, () => {
      const checks = Array.from({ length: 1 + random.below(5) }, (_, n) => {
        const start = h(random.fraction() * 0.05);
        return check(start, start + random.below(3) * HOUR, { name: `job${String(n)}`, ...results[random.below(results.length)] });
      });
      const open = pr({ commits: [{ id: "c", at: h(0), checks }] });
      const waited = turnsOf(open, h(100)).filter(({ turn }) => turn === "ci").length;
      expect(figuresOf([open], window).checks.reduce((sum, { finishedLast }) => sum + (finishedLast ?? 0), 0)).toBe(waited);
    });
  });
});
