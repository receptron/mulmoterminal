// @vitest-environment node
import { describe, it, expect, beforeEach, vi } from "vitest";
import { zipSync } from "fflate";
import { CALL_INTERVAL_MS, fetchEdinet, forgetCodeList, searchEdinet, unzipped, type EdinetDeps } from "../../../../server/backends/dataSources/edinetClient";

const KEY = "secret key/+1";
const KEY_FORMS = [KEY, "secret+key%2F%2B1", encodeURIComponent(KEY)];

/** Shift_JIS bytes for the characters the fixture uses, found by decoding every two-byte code. */
function shiftJis(text: string): Uint8Array {
  const decoder = new TextDecoder("shift_jis");
  const table = new Map<string, number[]>();
  for (let lead = 0x81; lead <= 0xfc; lead++)
    for (let trail = 0x40; trail <= 0xfc; trail++) {
      const char = decoder.decode(new Uint8Array([lead, trail]));
      if (!table.has(char)) table.set(char, [lead, trail]);
    }
  return new Uint8Array([...text].flatMap((char) => (char.charCodeAt(0) < 0x80 ? [char.charCodeAt(0)] : (table.get(char) ?? [0x3f]))));
}

const HEADER =
  "ＥＤＩＮＥＴコード,提出者種別,上場区分,連結の有無,資本金,決算日,提出者名,提出者名（英字）,提出者名（ヨミ）,所在地,提出者業種,証券コード,提出者法人番号";
const company = (code: string, name: string, sec: string, yearEnd = "3月31日") =>
  [code, "内国法人・組合", "上場", "有", "1", yearEnd, name, "", "", "東京", "業種", sec, "1"].map((cell) => `"${cell}"`).join(",");
const codeListZip = () =>
  zipSync({
    "EdinetcodeDlInfo.csv": shiftJis(
      [
        "ダウンロード実行日,2026年12月12日現在,件数,3件",
        HEADER,
        company("E02144", "トヨタ自動車株式会社", "72030"),
        company("E00540", "トヨタ紡織株式会社", "31160"),
        company("E02367", "任天堂株式会社", "79740"),
      ].join("\r\n"),
    ),
  });

const reportOn = (date: string) => ({
  docID: "S100TOYO",
  edinetCode: "E02144",
  filerName: "トヨタ自動車株式会社",
  docTypeCode: "120",
  docDescription: "有価証券報告書",
  periodStart: "2025-04-01",
  periodEnd: "2026-03-31",
  submitDateTime: `${date} 15:00`,
  csvFlag: "1",
  withdrawalStatus: "0",
});

const json = (body: unknown) => new Response(JSON.stringify(body), { headers: { "content-type": "application/json; charset=utf-8" } });
const zip = (body: Uint8Array) => new Response(body, { headers: { "content-type": "application/octet-stream" } });

interface Network {
  /** The day the report was filed on; every other day lists nothing. */
  filedOn?: string;
  listAnswer?: (date: string) => Response;
  documentAnswer?: () => Response;
}

function depsFor(network: Network, today = "2026-12-12") {
  const asked: string[] = [];
  const fetchImpl = vi.fn(async (url: string) => {
    asked.push(url);
    if (url.includes("Edinetcode.zip")) return zip(codeListZip());
    const date = new URL(url).searchParams.get("date") ?? "";
    if (url.includes("documents.json"))
      return network.listAnswer?.(date) ?? json({ metadata: { status: "200" }, results: date === network.filedOn ? [reportOn(date)] : [] });
    return network.documentAnswer?.() ?? json({ metadata: { status: "404", message: "Not Found" } });
  });
  const sleep = vi.fn(async () => undefined);
  const deps: EdinetDeps = { fetch: fetchImpl, sleep, now: () => new Date(`${today}T03:00:00Z`) };
  const listDays = () => asked.filter((url) => url.includes("documents.json")).map((url) => new URL(url).searchParams.get("date"));
  return { deps, fetchImpl, sleep, listDays };
}

beforeEach(() => forgetCodeList());

describe("searchEdinet", () => {
  it("lists the companies to choose from when the words fit several, asking no day", async () => {
    const { deps, listDays } = depsFor({});
    const found = await searchEdinet(KEY, "トヨタ", undefined, deps);
    expect(found.ok && found.value.kind === "companies" && found.value.companies.map((one) => one.edinetCode)).toEqual(["E02144", "E00540"]);
    expect(listDays()).toEqual([]);
  });

  it("walks back from the latest day until the annual report turns up, spacing every request", async () => {
    const { deps, listDays, sleep } = depsFor({ filedOn: "2026-06-24" });
    const found = await searchEdinet(KEY, "7203", undefined, deps);
    expect(found.ok && found.value.kind === "reports" && found.value.years).toEqual([
      { year: 2026, report: expect.objectContaining({ docId: "S100TOYO" }), daysAsked: 16 },
    ]);
    expect(listDays()[0]).toBe("2026-07-15");
    expect(listDays().at(-1)).toBe("2026-06-24");
    expect(sleep).toHaveBeenCalledTimes(listDays().length - 1);
    expect(sleep).toHaveBeenCalledWith(CALL_INTERVAL_MS);
  });

  it("looks at the year before when the latest year's report is not out yet", async () => {
    const { deps, listDays } = depsFor({ filedOn: "2025-06-18" }, "2026-05-01");
    const found = await searchEdinet(KEY, "E02144", undefined, deps);
    expect(found.ok && found.value.kind === "reports" && found.value.years.map((one) => [one.year, one.report?.docId ?? null])).toEqual([
      [2026, null],
      [2025, "S100TOYO"],
    ]);
    expect(listDays()[0]).toBe("2026-05-01");
  });

  it("searches every year named, saying which had no report", async () => {
    const { deps } = depsFor({ filedOn: "2025-06-18" });
    const found = await searchEdinet(KEY, "E02144", [2025, 2024], deps);
    expect(found.ok && found.value.kind === "reports" && found.value.years.map((one) => [one.year, one.report?.docId ?? null])).toEqual([
      [2025, "S100TOYO"],
      [2024, null],
    ]);
  });

  it("stops at a refusal and never names the key", async () => {
    const refusal = { StatusCode: 401, message: `Access denied for ${KEY_FORMS.join(" ")}` };
    const { deps, listDays } = depsFor({ listAnswer: () => json(refusal) });
    const found = await searchEdinet(KEY, "E02144", undefined, deps);
    expect(found).toEqual({ ok: false, error: expect.stringMatching(/^EDINET refused the request \(status 401\)/) });
    KEY_FORMS.forEach((form) => expect(JSON.stringify(found)).not.toContain(form));
    expect(listDays()).toHaveLength(1);
  });

  it("takes the key out of a runtime failure that quotes the URL", async () => {
    const { deps } = depsFor({});
    deps.fetch = async (url) => {
      if (url.includes("Edinetcode.zip")) return zip(codeListZip());
      throw new Error(`fetch failed: ${url}`);
    };
    const found = await searchEdinet(KEY, "E02144", undefined, deps);
    expect(found).toMatchObject({ ok: false, error: expect.stringContaining("Subscription-Key=<API key>") });
    KEY_FORMS.forEach((form) => expect(JSON.stringify(found)).not.toContain(form));
  });

  it("reads the list of filers once a day", async () => {
    const network = depsFor({ filedOn: "2026-07-15" });
    await searchEdinet(KEY, "7203", undefined, network.deps);
    await searchEdinet(KEY, "7203", undefined, network.deps);
    const codeListReads = () => network.fetchImpl.mock.calls.filter(([url]) => String(url).includes("Edinetcode.zip")).length;
    expect(codeListReads()).toBe(1);
    network.deps.now = () => new Date("2026-12-13T04:00:00Z");
    await searchEdinet(KEY, "7203", undefined, network.deps);
    expect(codeListReads()).toBe(2);
  });

  it("refuses a broken list of filers without keeping it, and asks again next time", async () => {
    const lists = [zipSync({ "EdinetcodeDlInfo.csv": shiftJis("banner\r\nnot a code list") }), zipSync({ "other.csv": shiftJis(HEADER) }), codeListZip()];
    const { deps } = depsFor({ filedOn: "2026-07-15" });
    const listFetches: string[] = [];
    const answer = deps.fetch;
    deps.fetch = async (url, init) => {
      if (!url.includes("Edinetcode.zip")) return answer(url, init);
      listFetches.push(url);
      return zip(lists[listFetches.length - 1] ?? codeListZip());
    };
    expect(await searchEdinet(KEY, "7203", undefined, deps)).toMatchObject({
      ok: false,
      error: expect.stringMatching(/^EDINET's list of filers could not be read: the list has no column/),
    });
    expect(await searchEdinet(KEY, "7203", undefined, deps)).toEqual({
      ok: false,
      error: "EDINET's list of filers could not be read: the ZIP held no EdinetcodeDlInfo.csv",
    });
    expect(await searchEdinet(KEY, "7203", undefined, deps)).toMatchObject({ ok: true, value: { kind: "reports" } });
    expect(listFetches).toHaveLength(3);
  });

  it("says so when the list of filers cannot be read", async () => {
    const { deps } = depsFor({});
    deps.fetch = async () => new Response("not a zip");
    expect(await searchEdinet(KEY, "7203", undefined, deps)).toMatchObject({
      ok: false,
      error: expect.stringMatching(/^EDINET's list of filers could not be read/),
    });
  });
});

const XBRL_HEADER = ["要素ID", "項目名", "コンテキストID", "相対年度", "連結・個別", "期間・時点", "ユニットID", "単位", "値"];
const utf16Tsv = (rows: string[][]) =>
  Buffer.from("\uFEFF" + [XBRL_HEADER, ...rows].map((cells) => cells.map((cell) => `"${cell}"`).join("\t")).join("\r\n"), "utf16le");
const SALES = ["jpcrp_cor:NetSalesSummaryOfBusinessResults", "売上高", "CurrentYearDuration", "当期", "連結", "期間", "JPY", "円", "48036704000000"];
const OTHER = ["jppfs_cor:Cash", "現金", "CurrentYearInstant", "当期末", "連結", "時点", "JPY", "円", "1"];

describe("fetchEdinet", () => {
  it("reads the main report's CSV out of the ZIP: its key figures and every item", async () => {
    const files = {
      "XBRL_TO_CSV/jpaud-aai-cc-001.csv": utf16Tsv([OTHER]),
      "XBRL_TO_CSV/jpcrp030000-asr-001_E02144.csv": utf16Tsv([SALES, OTHER]),
      "XBRL/PublicDoc/x.xbrl": new Uint8Array([1]),
    };
    const { deps } = depsFor({ documentAnswer: () => zip(zipSync(files)) });
    const filing = await fetchEdinet(KEY, "S100TOYO", deps);
    expect(filing.ok && filing.value.summary).toEqual({ header: ["項目", "連結・個別", "単位", "当期"], rows: [["売上高", "連結", "円", "48036704000000"]] });
    expect(filing.ok && filing.value.all.rows).toEqual([SALES, OTHER]);
  });

  it("explains a refusal sent as JSON, without the key", async () => {
    const { deps } = depsFor({ documentAnswer: () => json({ StatusCode: 401, message: `bad ${KEY}` }) });
    const filing = await fetchEdinet(KEY, "S100TOYO", deps);
    expect(filing).toEqual({ ok: false, error: "EDINET refused the request (status 401): bad <API key>" });
  });

  it("says so when the filing has no converted CSV, or the file is not a ZIP", async () => {
    const noCsv = depsFor({ documentAnswer: () => zip(zipSync({ "XBRL/PublicDoc/x.xbrl": new Uint8Array([1]) })) });
    expect(await fetchEdinet(KEY, "S100TOYO", noCsv.deps)).toEqual({ ok: false, error: "the filing has no CSV converted from its XBRL" });
    const broken = depsFor({ documentAnswer: () => zip(new Uint8Array([1, 2, 3])) });
    expect(await fetchEdinet(KEY, "S100TOYO", broken.deps)).toMatchObject({
      ok: false,
      error: expect.stringMatching(/^EDINET could not be read: the ZIP could not be opened/),
    });
  });
});

describe("unzipped", () => {
  const files = zipSync({ "a.csv": new Uint8Array(600), "b.csv": new Uint8Array(600), "c.txt": new Uint8Array(5000) });

  it("reads only the files asked for", () => {
    const read = unzipped(files, (name) => name.endsWith(".csv"));
    expect(read.ok && Object.keys(read.value).sort()).toEqual(["a.csv", "b.csv"]);
  });

  it("refuses an archive whose files add up past the limit, counting only those asked for", () => {
    expect(unzipped(files, (name) => name.endsWith(".csv"), 1000)).toMatchObject({
      ok: false,
      error: expect.stringMatching(/unpacks to more than can be read/),
    });
    expect(unzipped(files, (name) => name === "a.csv", 1000).ok).toBe(true);
  });
});
