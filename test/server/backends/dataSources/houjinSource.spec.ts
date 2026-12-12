// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from "vitest";
import { parseHoujinCsv, HOUJIN_CREDIT } from "../../../../server/backends/dataSources/houjinParse";
import { ROW_CLOSED, ROW_CURRENT, ROW_PAST, answerCsv } from "./houjinFixtures";

const client = vi.hoisted(() => ({ searchHoujinByName: vi.fn(), fetchHoujinNumbers: vi.fn() }));
vi.mock("../../../../server/backends/dataSources/houjinClient", () => client);

const { candidatesMessage, houjinDataset, houjinSource } = await import("../../../../server/backends/dataSources/houjinSource");

const parsed = (rows: string[], total?: number) => {
  const answer = parseHoujinCsv(answerCsv(rows, total));
  if (!answer) throw new Error("fixture");
  return answer;
};

beforeEach(() => vi.clearAllMocks());

describe("candidatesMessage", () => {
  it("lists each corporation with its address, kind and closure", () => {
    const lines = candidatesMessage(parsed([ROW_CURRENT, ROW_CLOSED]), "商号").split("\n");
    expect(lines.slice(1)).toEqual([
      "8040001999013 | 株式会社商号変更後 | 千葉県千葉市中央区蘇我５丁目９番１号 | 株式会社 | -",
      "5111101000006 | 株式会社合併消滅 | 東京都千代田区霞が関３丁目１番１号 | 株式会社 | 2020-03-31 合併による解散等",
    ]);
  });

  it("says how many fit when there are more than it lists, and what to do with none", () => {
    expect(candidatesMessage(parsed(Array(31).fill(ROW_CURRENT), 2500), "株").split("\n")[0]).toContain("2500 fit; the first 30 are listed");
    expect(candidatesMessage(parsed([]), "zzz")).toContain('No corporation with a published corporate number fits "zzz"');
  });
});

describe("houjinDataset", () => {
  it("saves every record with the agency's notice, and names a number that came back empty", () => {
    const dataset = houjinDataset(parsed([ROW_CURRENT, ROW_PAST]), ["8040001999013", "5111101000006"]);
    expect(dataset.tables[0]?.rows).toHaveLength(2);
    const said = dataset.describe(new Date("2026-12-12T00:00:00Z")).join("\n");
    expect(said).toContain("the agency's data as of 2020-04-02");
    expect(said).toContain("No record came back for 5111101000006.");
    expect(said).toContain(`Credit to show with the data: ${HOUJIN_CREDIT}`);
    expect(
      houjinDataset(parsed([ROW_CURRENT]), ["8040001999013"])
        .describe(new Date())
        .join("\n"),
    ).not.toContain("No record came back");
  });
});

describe("houjinSource", () => {
  it("looks a corporate number up directly, without history, and a name by name", async () => {
    client.fetchHoujinNumbers.mockResolvedValue({ ok: true, value: parsed([ROW_CURRENT]) });
    client.searchHoujinByName.mockResolvedValue({ ok: true, value: parsed([ROW_CURRENT]) });
    await houjinSource.search("KEY", " 8040001999013 ", undefined);
    expect(client.fetchHoujinNumbers).toHaveBeenCalledWith("KEY", ["8040001999013"], false);
    await houjinSource.search("KEY", "ﾄﾖﾀ 自動車", undefined);
    expect(client.searchHoujinByName).toHaveBeenCalledWith("KEY", "トヨタ\u3000自動車");
  });

  it("treats thirteen digits with a wrong check digit as a name", async () => {
    client.searchHoujinByName.mockResolvedValue({ ok: true, value: parsed([]) });
    await houjinSource.search("KEY", "8040001999014", undefined);
    expect(client.fetchHoujinNumbers).not.toHaveBeenCalled();
    expect(client.searchHoujinByName).toHaveBeenCalledWith("KEY", "８０４０００１９９９０１４");
  });

  it("fetches with history, and refuses ids that are not corporate numbers without asking", async () => {
    client.fetchHoujinNumbers.mockResolvedValue({ ok: true, value: parsed([ROW_CURRENT, ROW_PAST]) });
    const fetched = await houjinSource.fetchDataset("KEY", "8040001999013");
    expect(fetched.ok).toBe(true);
    expect(client.fetchHoujinNumbers).toHaveBeenCalledWith("KEY", ["8040001999013"], true);
    client.fetchHoujinNumbers.mockClear();
    expect(await houjinSource.fetchDataset("KEY", "8040001999014")).toEqual({
      ok: false,
      error: "8040001999014 is not up to 10 corporate numbers (13 digits with a valid check digit), comma-separated",
    });
    expect(await houjinSource.search("KEY", " ", undefined)).toEqual({
      ok: false,
      error: "search needs part of a corporation's name (up to 150 characters) or its 13-digit corporate number",
    });
    expect(client.fetchHoujinNumbers).not.toHaveBeenCalled();
  });

  it("passes a failure on", async () => {
    client.searchHoujinByName.mockResolvedValue({ ok: false, error: "boom" });
    expect(await houjinSource.search("KEY", "商号", undefined)).toEqual({ ok: false, error: "boom" });
  });
});
