// @vitest-environment node
import { describe, it, expect, vi } from "vitest";
import { runImportData, type DataSourceAdapter, type ImportDataDeps } from "../../../server/infra/tools/import-data-tool";
import { searchEstat, fetchEstat, type Fetch } from "../../../server/backends/dataSources/estatClient";
import { ESTAT_CREDIT, type EstatData } from "../../../server/backends/dataSources/estatParse";

const KEY = "secret-app-id-123";
const KEY_WITH_SPACE = "secret id/+1";
const FETCHED_AT = new Date("2026-12-12T07:00:00.000Z");

const data: EstatData = {
  table: { id: "0003448228", title: "年齢別人口", statName: "人口推計", govOrg: "総務省", surveyDate: "202010", updatedDate: "2021-04-20" },
  header: ["地域", "値"],
  rows: [
    ["全国", "126146"],
    ["東京都", "14047"],
  ],
  total: 2,
  notes: [{ symbol: "-", meaning: "該当数字がないもの" }],
};

function depsWith(over: Partial<DataSourceAdapter> = {}, key: string | null = KEY) {
  const adapter: DataSourceAdapter = {
    search: vi.fn(async () => ({ ok: true as const, value: { tables: [data.table], total: 1 } })),
    fetchTable: vi.fn(async () => ({ ok: true as const, value: data })),
    ...over,
  };
  const saveArtifact = vi.fn(async (rel: string) => `/ws/artifacts/${rel}`);
  const deps: ImportDataDeps = { key: vi.fn(async () => key), saveArtifact, adapters: { estat: adapter }, now: () => FETCHED_AT };
  return { deps, adapter, saveArtifact };
}

describe("runImportData", () => {
  it("lists candidate tables for a search", async () => {
    const { deps, adapter } = depsWith();
    const message = await runImportData({ action: "search", source: "estat", query: " 人口推計 ", surveyYears: "2020" }, deps);
    expect(adapter.search).toHaveBeenCalledWith(KEY, "人口推計", "2020");
    expect(message).toContain("0003448228 | 年齢別人口 | 人口推計 | 総務省 | survey 202010 | updated 2021-04-20");
  });

  it("says so when nothing matches", async () => {
    const { deps } = depsWith({ search: async () => ({ ok: true, value: { tables: [], total: 0 } }) });
    expect(await runImportData({ action: "search", source: "estat", query: "zzz" }, deps)).toMatch(/No e-Stat table matches "zzz"/);
  });

  it("saves a fetched table as CSV and answers its path, columns, notes and the credit", async () => {
    const { deps, saveArtifact } = depsWith();
    const message = await runImportData({ action: "fetch", source: "estat", tableId: "0003448228" }, deps);
    expect(saveArtifact).toHaveBeenCalledWith("data/estat/0003448228-20261212T070000Z.csv", "地域,値\n全国,126146\n東京都,14047\n");
    expect(message).toContain("Saved 2 rows to /ws/artifacts/data/estat/0003448228-20261212T070000Z.csv");
    expect(message).toContain('csv: { "file": "artifacts/data/estat/0003448228-20261212T070000Z.csv" }');
    expect(message).toContain("Columns: 地域, 値");
    expect(message).toContain("- = 該当数字がないもの");
    expect(message).toContain(ESTAT_CREDIT);
    expect(message).not.toMatch(/Only the first/);
  });

  it("says when e-Stat had more rows than one answer carries", async () => {
    const { deps } = depsWith({ fetchTable: async () => ({ ok: true, value: { ...data, total: 250000 } }) });
    expect(await runImportData({ action: "fetch", source: "estat", tableId: "1" }, deps)).toContain("Only the first 2 of 250000 rows");
  });

  it("stops with directions to Settings when no key is set, calling nothing", async () => {
    const { deps, adapter } = depsWith({}, null);
    const message = await runImportData({ action: "search", source: "estat", query: "x" }, deps);
    expect(message).toMatch(/Settings > Integrations > Data sources/);
    expect(message).toContain("ESTAT_APP_ID");
    expect(adapter.search).not.toHaveBeenCalled();
  });

  it("passes a source's refusal on, and saves nothing", async () => {
    const { deps, saveArtifact } = depsWith({ fetchTable: async () => ({ ok: false, error: "e-Stat refused the request (status 100): bad id" }) });
    expect(await runImportData({ action: "fetch", source: "estat", tableId: "1" }, deps)).toBe("importData: e-Stat refused the request (status 100): bad id");
    expect(saveArtifact).not.toHaveBeenCalled();
  });

  it("does not save an empty table", async () => {
    const { deps, saveArtifact } = depsWith({ fetchTable: async () => ({ ok: true, value: { ...data, rows: [] } }) });
    expect(await runImportData({ action: "fetch", source: "estat", tableId: "1" }, deps)).toMatch(/no rows/);
    expect(saveArtifact).not.toHaveBeenCalled();
  });

  it.each([
    [{}, /source must be/],
    [{ action: "search", source: "nope", query: "x" }, /source must be/],
    [{ action: "delete", source: "estat" }, /action must be/],
    [{ action: "search", source: "estat" }, /search needs a query/],
    [{ action: "search", source: "estat", query: "x".repeat(201) }, /search needs a query/],
    [{ action: "search", source: "estat", query: "x", surveyYears: "last year" }, /surveyYears is/],
    [{ action: "fetch", source: "estat" }, /numeric tableId/],
    [{ action: "fetch", source: "estat", tableId: "../etc/passwd" }, /numeric tableId/],
    [null, /source must be/],
  ])("refuses bad arguments without reading the key: %j", async (args, error) => {
    const { deps } = depsWith();
    expect(await runImportData(args, deps)).toMatch(error);
    expect(deps.key).not.toHaveBeenCalled();
  });

  it("never puts the key in what the agent reads", async () => {
    const { deps } = depsWith({ search: async () => ({ ok: false, error: "e-Stat could not be read: x" }) });
    const messages = await Promise.all([
      runImportData({ action: "search", source: "estat", query: "x" }, deps),
      runImportData({ action: "fetch", source: "estat", tableId: "1" }, deps),
    ]);
    messages.forEach((message) => expect(message).not.toContain(KEY));
  });
});

describe("estat client", () => {
  const answer =
    (body: unknown, status = 200) =>
    async () =>
      new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

  it("reads e-Stat's explanation from a refusal sent with an HTTP error status", async () => {
    const refused = await searchEstat(KEY, "x", undefined, answer({ GET_STATS_LIST: { RESULT: { STATUS: 100, ERROR_MSG: "認証に失敗しました。" } } }, 403));
    expect(refused).toEqual({ ok: false, error: "e-Stat refused the request (status 100): 認証に失敗しました。" });
  });

  it("names neither the URL nor the key when the request fails", async () => {
    const failing = async (url: string) => {
      throw new TypeError(`fetch failed for ${url}`);
    };
    const failure = await fetchEstat(KEY, "1", failing);
    expect(failure.ok).toBe(false);
    expect(JSON.stringify(failure)).toMatch(/e-Stat could not be read/);
    expect(JSON.stringify(failure)).not.toContain(KEY);
  });

  it.each([
    ["search", (fetchImpl: Fetch) => searchEstat(KEY_WITH_SPACE, "x", undefined, fetchImpl), "GET_STATS_LIST"],
    ["fetch", (fetchImpl: Fetch) => fetchEstat(KEY_WITH_SPACE, "1", fetchImpl), "GET_STATS_DATA"],
  ] as const)("takes the key out of e-Stat's own refusal message (%s), as typed and as encoded", async (_name, call, root) => {
    const message = `bad appId ${KEY_WITH_SPACE} / ${encodeURIComponent(KEY_WITH_SPACE)}`;
    const failure = await call(answer({ [root]: { RESULT: { STATUS: 100, ERROR_MSG: message } } }, 403));
    expect(failure).toEqual({ ok: false, error: "e-Stat refused the request (status 100): bad appId <application ID> / <application ID>" });
  });

  it("takes the encoded key out of a runtime message that quotes the URL", async () => {
    const failing = async (url: string) => {
      throw new TypeError(`fetch failed for ${url}`);
    };
    const failure = await fetchEstat(KEY_WITH_SPACE, "1", failing);
    const forms = [KEY_WITH_SPACE, new URLSearchParams({ appId: KEY_WITH_SPACE }).toString().slice("appId=".length), encodeURIComponent(KEY_WITH_SPACE)];
    forms.forEach((form) => expect(JSON.stringify(failure)).not.toContain(form));
    expect(JSON.stringify(failure)).toContain("appId=<application ID>&");
  });

  it("leaves a message alone when there is no key to take out", async () => {
    const refused = await searchEstat("", "x", undefined, answer({ GET_STATS_LIST: { RESULT: { STATUS: 100, ERROR_MSG: "no id" } } }, 403));
    expect(refused).toEqual({ ok: false, error: "e-Stat refused the request (status 100): no id" });
  });

  it("refuses an answer that is not JSON", async () => {
    const notJson = async () => new Response("<html>maintenance</html>", { status: 503 });
    expect(await fetchEstat(KEY, "1", notJson)).toMatchObject({ ok: false, error: expect.stringMatching(/e-Stat could not be read/) });
  });
});
