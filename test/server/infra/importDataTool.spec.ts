// @vitest-environment node
import { describe, it, expect, vi } from "vitest";
import { runImportData, type ImportDataDeps } from "../../../server/infra/tools/import-data-tool";
import { searchEstat, fetchEstat } from "../../../server/backends/dataSources/estatClient";
import type { Fetch } from "../../../server/backends/dataSources/fetchBounded";
import type { Parsed } from "../../../server/backends/dataSources/parsed";
import type { DataSourceAdapter } from "../../../server/backends/dataSources/sourceAdapter";
import { estatDataset, estatSearchMessage } from "../../../server/backends/dataSources/estatSource";
import { ESTAT_CREDIT, type EstatData, type EstatTable } from "../../../server/backends/dataSources/estatParse";
import { edinetSearchMessage, filingDataset } from "../../../server/backends/dataSources/edinetSource";
import { EDINET_CREDIT, editedNote, type EdinetDoc } from "../../../server/backends/dataSources/edinetParse";
import type { EdinetFiling, EdinetSearch } from "../../../server/backends/dataSources/edinetClient";
import type { EdinetCompany } from "../../../server/backends/dataSources/edinetCodes";
import { bojDataset, databasesMessage, seriesMessage } from "../../../server/backends/dataSources/bojSource";
import { BOJ_CREDIT, BOJ_DATABASES, type BojSeriesData } from "../../../server/backends/dataSources/bojParse";
import type { BojFetch } from "../../../server/backends/dataSources/bojClient";
import { gbizDataset } from "../../../server/backends/dataSources/gbizSource";
import { GBIZ_CREDIT } from "../../../server/backends/dataSources/gbizParse";
import type { GbizRecord } from "../../../server/backends/dataSources/gbizClient";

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

/** What e-Stat's client answers, run through the real e-Stat adapter, so the sentences checked are its own. */
interface EstatAnswers {
  search?: () => Promise<Parsed<{ tables: EstatTable[]; total: number }>>;
  fetchTable?: () => Promise<Parsed<EstatData>>;
}

function depsWith(over: EstatAnswers = {}, key: string | null = KEY) {
  const search = over.search ?? (async () => ({ ok: true as const, value: { tables: [data.table], total: 1 } }));
  const fetchTable = over.fetchTable ?? (async () => ({ ok: true as const, value: data }));
  const adapter: DataSourceAdapter = {
    search: vi.fn(async (_key: string, query: string) => {
      const found = await search();
      return found.ok ? { ok: true as const, value: estatSearchMessage(found.value, query) } : found;
    }),
    fetchDataset: vi.fn(async () => {
      const table = await fetchTable();
      return table.ok ? { ok: true as const, value: estatDataset(table.value) } : table;
    }),
  };
  const saveArtifact = vi.fn(async (rel: string) => `/ws/artifacts/${rel}`);
  const deps: ImportDataDeps = {
    key: vi.fn(async () => key),
    saveArtifact,
    adapters: { estat: adapter, edinet: adapter, gbiz: adapter, houjin: adapter, fred: adapter, sec: adapter, boj: adapter },
    now: () => FETCHED_AT,
  };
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

  it("asks for the user's own contact, not a key, for a source that wants one", async () => {
    const { deps, adapter } = depsWith({}, null);
    const message = await runImportData({ action: "search", source: "sec", query: "apple" }, deps);
    expect(message).toContain("No sec contact is set");
    expect(message).toContain("their own email address");
    expect(message).toContain("SEC_EDGAR_CONTACT");
    expect(message).toContain("https://www.sec.gov/os/accessing-edgar-data");
    expect(message).not.toContain("free, from");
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

describe("importData with EDINET", () => {
  const toyota: EdinetCompany = {
    edinetCode: "E02144",
    name: "トヨタ自動車株式会社",
    nameKana: "",
    nameEn: "",
    secCode: "72030",
    listed: true,
    fiscalYearEnd: { month: 3, day: 31 },
  };
  const report: EdinetDoc = {
    docId: "S100TOYO",
    edinetCode: "E02144",
    filerName: toyota.name,
    docTypeCode: "120",
    docDescription: "有価証券報告書－第122期",
    periodStart: "2025-04-01",
    periodEnd: "2026-03-31",
    submitDateTime: "2026-06-24 15:00",
    hasCsv: true,
    withdrawn: false,
  };
  const summary = { header: ["項目", "連結・個別", "単位", "当期"], rows: [["売上高", "連結", "円", "100"]] };
  const all = {
    header: ["要素ID", "値"],
    rows: [
      ["a", "1"],
      ["b", "=HYPERLINK(1)"],
    ],
  };

  function edinetDeps(search: EdinetSearch, filing: EdinetFiling = { summary, all }) {
    const adapter: DataSourceAdapter = {
      search: vi.fn(async (_key: string, query: string) => ({ ok: true as const, value: edinetSearchMessage(search, query) })),
      fetchDataset: vi.fn(async (_key: string, docId: string) => ({ ok: true as const, value: filingDataset(docId, filing) })),
    };
    const saveArtifact = vi.fn<(rel: string, text: string) => Promise<string>>(async (rel) => `/ws/artifacts/${rel}`);
    const deps: ImportDataDeps = {
      key: vi.fn(async () => KEY),
      saveArtifact,
      adapters: { estat: adapter, edinet: adapter, gbiz: adapter, houjin: adapter, fred: adapter, sec: adapter, boj: adapter },
      now: () => FETCHED_AT,
    };
    return { deps, adapter, saveArtifact };
  }

  it("lists a company's annual reports, and says which year had none", async () => {
    const { deps } = edinetDeps({
      kind: "reports",
      company: toyota,
      years: [
        { year: 2026, report, daysAsked: 3 },
        { year: 2025, report: null, daysAsked: 70 },
      ],
    });
    const message = await runImportData({ action: "search", source: "edinet", query: "トヨタ自動車", surveyYears: "2025-2026" }, deps);
    expect(message).toContain("Annual reports (有価証券報告書) of トヨタ自動車株式会社 (E02144)");
    expect(message).toContain("S100TOYO | 有価証券報告書－第122期 | period 2025-04-01 to 2026-03-31 | filed 2026-06-24 15:00 | CSV");
    expect(message).toContain("No annual report was found for the fiscal year ending in 2025 (70 weekdays asked)");
  });

  it("asks the user to pick when several companies match, and says when none does", async () => {
    const boshoku = { ...toyota, edinetCode: "E00540", name: "トヨタ紡織株式会社", secCode: "31160" };
    const several = await runImportData(
      { action: "search", source: "edinet", query: "トヨタ" },
      edinetDeps({ kind: "companies", companies: [toyota, boshoku] }).deps,
    );
    expect(several).toContain('Several EDINET filers match "トヨタ"');
    expect(several).toContain("E02144 | トヨタ自動車株式会社 | 7203 | listed | year end 3/31");
    const none = await runImportData({ action: "search", source: "edinet", query: "zzz" }, edinetDeps({ kind: "companies", companies: [] }).deps);
    expect(none).toMatch(/No EDINET filer matches "zzz"/);
  });

  it("saves the key figures to show and every item beside them, with both credits", async () => {
    const { deps, saveArtifact } = edinetDeps({ kind: "companies", companies: [] });
    const message = await runImportData({ action: "fetch", source: "edinet", tableId: "S100TOYO" }, deps);
    expect(saveArtifact.mock.calls.map(([rel]) => rel)).toEqual([
      "data/edinet/S100TOYO-summary-20261212T070000Z.csv",
      "data/edinet/S100TOYO-all-20261212T070000Z.csv",
    ]);
    expect(saveArtifact.mock.calls[1]?.[1]).toBe("要素ID,値\na,1\nb,'=HYPERLINK(1)\n");
    expect(message).toContain('csv: { "file": "artifacts/data/edinet/S100TOYO-summary-20261212T070000Z.csv" }');
    expect(message).toContain("Also saved 2 rows, every item in the filing, to /ws/artifacts/data/edinet/S100TOYO-all-20261212T070000Z.csv");
    expect(message).toContain(EDINET_CREDIT);
    expect(message).toContain(editedNote("S100TOYO"));
  });

  it("shows every item when the filing has no key figures, without claiming an edit", async () => {
    const { deps, saveArtifact } = edinetDeps({ kind: "companies", companies: [] }, { summary: { header: summary.header, rows: [] }, all });
    const message = await runImportData({ action: "fetch", source: "edinet", tableId: "S100TOYO" }, deps);
    expect(saveArtifact.mock.calls.map(([rel]) => rel)).toEqual(["data/edinet/S100TOYO-all-20261212T070000Z.csv"]);
    expect(message).toContain("no key-figures section");
    expect(message).not.toContain(editedNote("S100TOYO"));
  });

  it.each([
    [{ action: "fetch", source: "edinet", tableId: "0003448228" }, /document id/],
    [{ action: "fetch", source: "edinet", tableId: "s100toyo" }, /document id/],
    [{ action: "fetch", source: "estat", tableId: "S100TOYO" }, /numeric tableId/],
    [{ action: "search", source: "edinet", query: "x", surveyYears: "202401" }, /surveyYears for edinet/],
    [{ action: "search", source: "edinet", query: "x", surveyYears: "2020-2024" }, /surveyYears for edinet/],
  ])("refuses what EDINET cannot take, before reading the key: %j", async (args, error) => {
    const { deps } = edinetDeps({ kind: "companies", companies: [] });
    expect(await runImportData(args, deps)).toMatch(error);
    expect(deps.key).not.toHaveBeenCalled();
  });

  it.each([
    [{ action: "fetch", source: "houjin", tableId: "8040001999014" }, /13-digit corporate numbers/],
    [{ action: "fetch", source: "houjin", tableId: "8040001999013,8040001999013" }, /13-digit corporate numbers/],
    [{ action: "search", source: "houjin", query: "x", surveyYears: "2024" }, /houjin takes no surveyYears/],
  ])("refuses what the corporate-number source cannot take, before reading the key: %j", async (args, error) => {
    const { deps, adapter } = depsWith();
    expect(await runImportData(args, deps)).toMatch(error);
    expect(deps.key).not.toHaveBeenCalled();
    expect(adapter.fetchDataset).not.toHaveBeenCalled();
    expect(adapter.search).not.toHaveBeenCalled();
  });

  it("fetches checked corporate numbers from the corporate-number source", async () => {
    const { deps, adapter } = depsWith();
    await runImportData({ action: "fetch", source: "houjin", tableId: "8040001999013,5111101000006" }, deps);
    expect(adapter.fetchDataset).toHaveBeenCalledWith(KEY, "8040001999013,5111101000006", undefined);
  });

  it("points to EDINET's own key when none is set", async () => {
    const { deps } = edinetDeps({ kind: "companies", companies: [] });
    deps.key = async () => null;
    expect(await runImportData({ action: "search", source: "edinet", query: "x" }, deps)).toContain("EDINET_API_KEY");
  });
});

describe("importData with the Bank of Japan", () => {
  const monthly: BojSeriesData = {
    code: "MAM1NAM2M2MO",
    name: "マネーストック/M2/平残",
    unit: "億円",
    frequency: "MONTHLY",
    lastUpdate: "20261210",
    points: [
      { date: "202412", value: 1250000 },
      { date: "202501", value: null },
      { date: "202502", value: 1260000.5 },
    ],
  };

  function bojDeps(fetched: BojFetch = { series: [monthly], partial: false }) {
    const adapter: DataSourceAdapter = {
      search: vi.fn(async () => ({ ok: true as const, value: databasesMessage(BOJ_DATABASES, true) })),
      fetchDataset: vi.fn(async (_key: string, _id: string, period?: string) => ({
        ok: true as const,
        value: bojDataset(fetched, period === "2025" ? [2025, 2025] : null),
      })),
    };
    const saveArtifact = vi.fn<(rel: string, text: string) => Promise<string>>(async (rel) => `/ws/artifacts/${rel}`);
    const key = vi.fn(async () => KEY);
    const deps: ImportDataDeps = {
      key,
      saveArtifact,
      adapters: { estat: adapter, edinet: adapter, gbiz: adapter, houjin: adapter, fred: adapter, sec: adapter, boj: adapter },
      now: () => FETCHED_AT,
    };
    return { deps, adapter, saveArtifact, key };
  }

  it("needs no key: it never asks for one, and passes none on", async () => {
    const { deps, adapter, key } = bojDeps();
    deps.key = vi.fn(async () => null);
    await runImportData({ action: "search", source: "boj", query: "マネー" }, deps);
    expect(deps.key).not.toHaveBeenCalled();
    expect(key).not.toHaveBeenCalled();
    expect(adapter.search).toHaveBeenCalledWith("", "マネー", undefined);
  });

  it("saves the series as one long table under a file-safe name, with the credit", async () => {
    const { deps, adapter, saveArtifact } = bojDeps();
    const message = await runImportData({ action: "fetch", source: "boj", tableId: "MD02'MAM1NAM2M2MO,A%B" }, deps);
    expect(adapter.fetchDataset).toHaveBeenCalledWith("", "MD02'MAM1NAM2M2MO,A%B", undefined);
    expect(saveArtifact.mock.calls.map(([rel]) => rel)).toEqual(["data/boj/MD02_MAM1NAM2M2MO_A_B-20261212T070000Z.csv"]);
    expect(saveArtifact.mock.calls[0]?.[1]).toBe(
      "系列コード,系列名,単位,時点,値\nMAM1NAM2M2MO,マネーストック/M2/平残,億円,2024-12,1250000\nMAM1NAM2M2MO,マネーストック/M2/平残,億円,2025-01,\nMAM1NAM2M2MO,マネーストック/M2/平残,億円,2025-02,1260000.5\n",
    );
    expect(message).toContain("Columns: 系列コード, 系列名, 単位, 時点, 値");
    expect(message).toContain("MAM1NAM2M2MO: マネーストック/M2/平残 (億円, MONTHLY, last updated 20261210)");
    expect(message).toContain(`Credit to show with the data: ${BOJ_CREDIT}`);
    expect(message).not.toContain("Only part");
  });

  it("keeps the saved name short when many series are fetched together", async () => {
    const { deps, saveArtifact } = bojDeps();
    const codes = Array.from({ length: 20 }, (_, index) => `TK99F0000601GCQ000${String(index).padStart(2, "0")}`).join(",");
    await runImportData({ action: "fetch", source: "boj", tableId: `CO'${codes}` }, deps);
    const rel = saveArtifact.mock.calls[0]?.[0] ?? "";
    expect(rel).toMatch(/^data\/boj\/CO_TK99F0000601GCQ00000_[A-Z0-9_]+-[0-9a-f]{12}-20261212T070000Z\.csv$/);
    expect(rel.split("/").pop()?.length).toBeLessThan(160);
  });

  it("passes the years to keep on to a fetch, and says what was kept", async () => {
    const { deps, adapter, saveArtifact } = bojDeps();
    const message = await runImportData({ action: "fetch", source: "boj", tableId: "MD02'MAM1NAM2M2MO", surveyYears: "2025" }, deps);
    expect(adapter.fetchDataset).toHaveBeenCalledWith("", "MD02'MAM1NAM2M2MO", "2025");
    expect(saveArtifact.mock.calls[0]?.[1].split("\n").filter((line) => line !== "")).toHaveLength(3);
    expect(message).toContain("Only 2025 was kept.");
  });

  it("says when only part was taken, and when the years asked hold no data", async () => {
    const partial = bojDeps({ series: [monthly], partial: true });
    expect(await runImportData({ action: "fetch", source: "boj", tableId: "MD02'MAM1NAM2M2MO" }, partial.deps)).toContain("Only part of the data was taken");
    const empty = bojDeps({ series: [], partial: false });
    expect(await runImportData({ action: "fetch", source: "boj", tableId: "MD02'X" }, empty.deps)).toBe("Table MD02'X has no rows to save.");
  });

  it.each([
    [{ action: "fetch", source: "boj", tableId: "FXERD01" }, /a database and series codes/],
    [{ action: "fetch", source: "boj", tableId: "XX'A" }, /a database and series codes/],
    [{ action: "fetch", source: "boj", tableId: "FM08'A", surveyYears: "202401" }, /surveyYears for boj/],
    [{ action: "search", source: "boj", query: "FM08 ドル", surveyYears: "2024-2015" }, /surveyYears for boj/],
    [{ action: "search", source: "nasdaq", query: "x" }, /source must be one of estat, edinet, gbiz, houjin, fred, sec, boj/],
  ])("refuses what the Bank's source cannot take: %j", async (args, error) => {
    const { deps, adapter } = bojDeps();
    expect(await runImportData(args, deps)).toMatch(error);
    expect(adapter.fetchDataset).not.toHaveBeenCalled();
    expect(adapter.search).not.toHaveBeenCalled();
  });

  it("still ignores surveyYears on an e-Stat or EDINET fetch, as before", async () => {
    const { deps, adapter } = bojDeps();
    await runImportData({ action: "fetch", source: "estat", tableId: "0003448228", surveyYears: "not a period" }, deps);
    expect(adapter.fetchDataset).toHaveBeenCalledWith(KEY, "0003448228", undefined);
  });
});

describe("the Bank of Japan's search messages", () => {
  it("lists the databases to choose from, or those the words name", () => {
    expect(databasesMessage(BOJ_DATABASES, true).split("\n")).toHaveLength(BOJ_DATABASES.length + 1);
    expect(databasesMessage([{ db: "FM08", name: "外国為替市況" }], false)).toBe(
      "These databases fit the words. Search again with one's code and words, e.g. `FM08 ドル`:\nFM08 | 外国為替市況",
    );
  });

  it("lists series with ids to fetch, readable periods, and how many more fit", () => {
    const series = {
      code: "FXERD01",
      name: "ドル・円",
      unit: "￥／＄",
      frequency: "DAILY",
      category: "外国為替市況",
      start: "19990101",
      end: "20261209",
      lastUpdate: "20261211",
    };
    const message = seriesMessage({ db: "FM08", name: "外国為替市況" }, ["ドル"], { matches: [series], total: 31 });
    expect(message).toContain("31 fit; the first 1 are listed");
    expect(message).toContain("FM08'FXERD01 | ドル・円 | ￥／＄ | DAILY | 1999-01-01 to 2026-12-09 | updated 20261211");
    expect(seriesMessage({ db: "FM08", name: "外国為替市況" }, ["zzz"], { matches: [], total: 0 })).toBe(
      'No series in FM08 (外国為替市況) fits "zzz". Try other words, or another database.',
    );
  });
});

describe("importData with gBizINFO", () => {
  const NUMBER = "1180301018771";
  const record: GbizRecord = {
    basic: { corporate_number: NUMBER, name: "トヨタ自動車株式会社" },
    finance: null,
    workplace: null,
    lists: new Map([["subsidy", { subsidy: [{ title: "補助金A", amount: "1000" }] }]]),
    unread: [],
  };

  function gbizDeps(key: string | null = KEY) {
    const adapter: DataSourceAdapter = {
      search: vi.fn(async () => ({ ok: true as const, value: "listed" })),
      fetchDataset: vi.fn(async () => ({ ok: true as const, value: gbizDataset(record) })),
    };
    const saveArtifact = vi.fn<(rel: string, text: string) => Promise<string>>(async (rel) => `/ws/artifacts/${rel}`);
    const deps: ImportDataDeps = {
      key: vi.fn(async () => key),
      saveArtifact,
      adapters: { estat: adapter, edinet: adapter, gbiz: adapter, houjin: adapter, fred: adapter, sec: adapter, boj: adapter },
      now: () => FETCHED_AT,
    };
    return { deps, adapter, saveArtifact };
  }

  it("asks for a token, naming where to get one, when none is set", async () => {
    const { deps, adapter } = gbizDeps(null);
    const message = await runImportData({ action: "search", source: "gbiz", query: "トヨタ" }, deps);
    expect(message).toContain("GBIZINFO_API_TOKEN");
    expect(message).toContain("https://info.gbiz.go.jp/hojin/various_registration/form");
    expect(adapter.search).not.toHaveBeenCalled();
  });

  it("refuses a fetch id that is not a corporate number, and any surveyYears", async () => {
    const { deps, adapter } = gbizDeps();
    expect(await runImportData({ action: "fetch", source: "gbiz", tableId: "123" }, deps)).toContain("13-digit corporate number");
    expect(await runImportData({ action: "search", source: "gbiz", query: "トヨタ", surveyYears: "2024" }, deps)).toContain("gbiz takes no surveyYears");
    expect(adapter.fetchDataset).not.toHaveBeenCalled();
  });

  it("saves the overview and each part that holds something, with the credit", async () => {
    const { deps, adapter, saveArtifact } = gbizDeps();
    const message = await runImportData({ action: "fetch", source: "gbiz", tableId: NUMBER }, deps);
    expect(adapter.fetchDataset).toHaveBeenCalledWith(KEY, NUMBER, undefined);
    expect(saveArtifact.mock.calls.map(([rel]) => rel)).toEqual([
      `data/gbiz/${NUMBER}-20261212T070000Z.csv`,
      `data/gbiz/${NUMBER}-subsidy-20261212T070000Z.csv`,
    ]);
    expect(saveArtifact.mock.calls[1]?.[1]).toBe("補助金等,金額,認定日,府省,対象,出典元\n補助金A,1000,,,,\n");
    expect(message).toContain(GBIZ_CREDIT);
  });
});

describe("importData with FRED", () => {
  function fredDeps(key: string | null = KEY) {
    const adapter: DataSourceAdapter = {
      search: vi.fn(async () => ({ ok: true as const, value: "listed" })),
      fetchDataset: vi.fn(async () => ({
        ok: true as const,
        value: {
          tables: [{ suffix: "", about: "", header: ["series_id", "date", "value"], rows: [["UNRATE", "2024-01-01", "3.7"]] }],
          describe: () => ["described"],
        },
      })),
    };
    const saveArtifact = vi.fn<(rel: string, text: string) => Promise<string>>(async (rel) => `/ws/artifacts/${rel}`);
    const deps: ImportDataDeps = {
      key: vi.fn(async () => key),
      saveArtifact,
      adapters: { estat: adapter, edinet: adapter, gbiz: adapter, houjin: adapter, fred: adapter, sec: adapter, boj: adapter },
      now: () => FETCHED_AT,
    };
    return { deps, adapter, saveArtifact };
  }

  it("asks for a key, naming where to get one, when none is set", async () => {
    const { deps, adapter } = fredDeps(null);
    const message = await runImportData({ action: "search", source: "fred", query: "unemployment" }, deps);
    expect(message).toContain("FRED_API_KEY");
    expect(message).toContain("https://fredaccount.stlouisfed.org/apikeys");
    expect(adapter.search).not.toHaveBeenCalled();
  });

  it("passes the years with a fetch, and refuses ids and years it cannot take", async () => {
    const { deps, adapter, saveArtifact } = fredDeps();
    await runImportData({ action: "fetch", source: "fred", tableId: "UNRATE,CPIAUCSL", surveyYears: "2015-2024" }, deps);
    expect(adapter.fetchDataset).toHaveBeenCalledWith(KEY, "UNRATE,CPIAUCSL", "2015-2024");
    expect(saveArtifact.mock.calls.map(([rel]) => rel)).toEqual(["data/fred/UNRATE_CPIAUCSL-20261212T070000Z.csv"]);
    expect(await runImportData({ action: "fetch", source: "fred", tableId: "A/B" }, deps)).toContain("up to 10 ids joined by commas");
    expect(await runImportData({ action: "fetch", source: "fred", tableId: "UNRATE", surveyYears: "202401" }, deps)).toContain("surveyYears for fred");
    expect(adapter.fetchDataset).toHaveBeenCalledTimes(1);
  });
});
