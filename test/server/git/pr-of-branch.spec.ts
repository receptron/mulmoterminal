// @vitest-environment node
import { describe, it, expect, vi } from "vitest";
import { fetchBranchPr, MAX_ROWS, parseBranchPr } from "../../../server/git/pr-of-branch.js";
import { PR_UNREADABLE } from "../../../server/routes/issueSessionWatch.js";

const runGh = vi.hoisted(() => vi.fn<(args: string[]) => Promise<{ ok: boolean; stdout: string; stderr: string }>>());
vi.mock("../../../server/git/gh.js", () => ({ runGh }));

const STARTED = Date.parse("2026-11-24T06:00:00Z");
const BEFORE = "2026-11-24T05:59:59Z";
const AFTER = "2026-11-24T06:00:01Z";
const parse = (stdout: string): ReturnType<typeof parseBranchPr> => parseBranchPr(stdout, STARTED);

describe("parseBranchPr", () => {
  it("takes the newest PR from the branch", () => {
    expect(
      parse(
        `[{"isCrossRepository":false,"number":12,"state":"MERGED","mergedAt":"${AFTER}"},{"isCrossRepository":false,"number":9,"state":"CLOSED","closedAt":"${AFTER}"}]`,
      ),
    ).toEqual({
      number: 12,
      state: "MERGED",
    });
    expect(parse('[{"isCrossRepository":false,"number":9,"state":"OPEN"}]')).toEqual({ number: 9, state: "OPEN" });
  });

  it("is none when the list has no well-formed PR", () => {
    ["[]", '[{"isCrossRepository":false,"number":"9","state":"OPEN"}]', '[{"isCrossRepository":false,"number":9,"state":"DRAFT"}]', "[null]"].forEach(
      (stdout) => expect(parse(stdout), stdout).toBeNull(),
    );
  });

  // Not "no PR": the watch must not finish an implementer on an answer it could not read.
  it("is unreadable when the answer is not a list", () => {
    ["", "not json", "{}", "null", '"x"'].forEach((stdout) => expect(parse(stdout), stdout).toBe(PR_UNREADABLE));
  });

  it("skips a malformed row for the next well-formed one", () => {
    expect(parse(`[{"state":"OPEN"},{"isCrossRepository":false,"number":9,"state":"CLOSED","closedAt":"${AFTER}"}]`)).toEqual({ number: 9, state: "CLOSED" });
  });

  it.each(["true", "null"])("is not one from a fork, where anybody has a branch of that name (%s)", (isFork) => {
    const row = `{"number":13,"state":"MERGED","mergedAt":"${AFTER}","isCrossRepository":${isFork}}`;
    expect(parse(`[${row}]`)).toBeNull();
    expect(parse(`[${row},{"isCrossRepository":false,"number":9,"state":"OPEN"}]`)).toEqual({ number: 9, state: "OPEN" });
  });

  it("is not known to be missing when the list was full: it may be behind those of forks", () => {
    const fork = { number: 13, state: "OPEN", isCrossRepository: true };
    const full = Array.from({ length: MAX_ROWS }, () => fork);
    expect(parse(JSON.stringify(full))).toBe(PR_UNREADABLE);
    expect(parse(JSON.stringify(full.slice(1)))).toBeNull();
    expect(parse(JSON.stringify([...full.slice(1), { ...fork, number: 9, isCrossRepository: false }]))).toEqual({ number: 9, state: "OPEN" });
  });

  // #3440: the issue's branch keeps its name, so a PR an earlier attempt closed is still listed.
  describe("a PR that was over before the implementer started", () => {
    it.each([
      ["closed", `{"isCrossRepository":false,"number":3422,"state":"CLOSED","closedAt":"${BEFORE}"}`],
      ["merged", `{"isCrossRepository":false,"number":3422,"state":"MERGED","mergedAt":"${BEFORE}","closedAt":"${BEFORE}"}`],
    ])("is not its answer when it was %s before", (_label, row) => {
      expect(parse(`[${row}]`)).toBeNull();
    });

    it("gives way to an older one that is still open, or to a newer one", () => {
      expect(
        parse(`[{"isCrossRepository":false,"number":30,"state":"CLOSED","closedAt":"${BEFORE}"},{"isCrossRepository":false,"number":20,"state":"OPEN"}]`),
      ).toEqual({ number: 20, state: "OPEN" });
      expect(
        parse(
          `[{"isCrossRepository":false,"number":31,"state":"CLOSED","closedAt":"${AFTER}"},{"isCrossRepository":false,"number":30,"state":"CLOSED","closedAt":"${BEFORE}"}]`,
        ),
      ).toEqual({
        number: 31,
        state: "CLOSED",
      });
    });

    it("counts once reopened, as open", () => {
      expect(parse('[{"isCrossRepository":false,"number":3422,"state":"OPEN","closedAt":null}]')).toEqual({ number: 3422, state: "OPEN" });
    });

    it("counts when it ended at the very moment of the start, or after", () => {
      expect(parse(`[{"isCrossRepository":false,"number":9,"state":"CLOSED","closedAt":"2026-11-24T06:00:00Z"}]`)).toEqual({ number: 9, state: "CLOSED" });
      expect(parse(`[{"isCrossRepository":false,"number":9,"state":"MERGED","mergedAt":"${AFTER}","closedAt":"${BEFORE}"}]`)).toEqual({
        number: 9,
        state: "MERGED",
      });
    });

    it.each([
      ["no end time", '{"isCrossRepository":false,"number":9,"state":"CLOSED"}'],
      ["an end time that does not parse", '{"isCrossRepository":false,"number":9,"state":"CLOSED","closedAt":"soon"}'],
      ["an end time of the wrong type", '{"isCrossRepository":false,"number":9,"state":"CLOSED","closedAt":5}'],
    ])("still counts a closed PR with %s, as before the time was asked for", (_label, row) => {
      expect(parse(`[${row}]`)).toEqual({ number: 9, state: "CLOSED" });
    });
  });
});

it("asks github.com, whatever host gh would take by itself", async () => {
  runGh.mockResolvedValue({ ok: true, stdout: "[]", stderr: "" });
  expect(await fetchBranchPr("o/r", "issue/7", STARTED)).toBeNull();
  const fields = "number,state,closedAt,mergedAt,isCrossRepository";
  expect(runGh.mock.calls[0]?.[0]).toEqual([
    "pr",
    "list",
    "--repo",
    "github.com/o/r",
    "--head",
    "issue/7",
    "--state",
    "all",
    "--json",
    fields,
    "--limit",
    String(MAX_ROWS),
  ]);
  runGh.mockResolvedValue({ ok: false, stdout: "", stderr: "" });
  expect(await fetchBranchPr("o/r", "issue/7", STARTED)).toBe(PR_UNREADABLE);
});
