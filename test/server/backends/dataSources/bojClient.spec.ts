// @vitest-environment node
import { describe, it, expect, vi } from "vitest";
import { shiftJis } from "../../../support/shiftJis";
import { MAX_PAGES, fetchBoj, searchBoj, type BojDeps } from "../../../../server/backends/dataSources/bojClient";

const HEADER =
  "SERIES_CODE,NAME_OF_TIME_SERIES_J,NAME_OF_TIME_SERIES,UNIT_J,UNIT,FREQUENCY,CATEGORY_J,CATEGORY,LAYER1,LAYER2,LAYER3,LAYER4,LAYER5,START_OF_THE_TIME_SERIES,END_OF_THE_TIME_SERIES,LAST_UPDATE,NOTES_J,NOTES";
const METADATA = [
  "STATUS,200",
  "MESSAGEID,M181000I",
  "MESSAGE,正常に終了しました。",
  "DATE,2026-12-12T5:00:47.469+09:00",
  "DB,FM08",
  HEADER,
  ",外国為替相場状況(日次）,Foreign Exchange Rates (Daily),,,,,,1,0,0,0,0,,,,,",
  "FXERD01,東京市場　ドル・円　スポット　9時時点,US.Dollar/Yen,￥／＄,Yen per Dollar,DAILY,外国為替市況,Foreign Exchange Rates,1,1,0,0,0,19990101,20261209,20261211,,",
  'FXERD31,東京市場　ユーロ・円,"Euro/Yen, Tokyo",￥／ユーロ,Yen per Euro,DAILY,外国為替市況,Foreign Exchange Rates,1,2,0,0,0,19990104,20261209,20261211,,',
].join("\r\n");

/** A body sent in pieces of `size` bytes, so a two-byte character and a line both straddle chunks. */
function chunked(bytes: Uint8Array, size: number): ReadableStream<Uint8Array> {
  let offset = 0;
  return new ReadableStream({
    pull(controller) {
      if (offset >= bytes.length) return controller.close();
      controller.enqueue(bytes.slice(offset, offset + size));
      offset += size;
    },
  });
}

const csvAnswer = (text: string, size = 7) => new Response(chunked(shiftJis(text), size), { headers: { "content-type": "text/csv" } });
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json; charset=utf-8" } });

function depsWith(answer: (url: URL) => Response | Promise<Response>) {
  const asked: URL[] = [];
  const pace = vi.fn(async () => undefined);
  const deps: BojDeps = {
    fetch: async (url) => {
      const parsed = new URL(url);
      asked.push(parsed);
      return answer(parsed);
    },
    pace,
  };
  return { deps, asked, pace };
}

describe("searchBoj", () => {
  it("reads the database's list of series in Shift_JIS, a piece at a time, and keeps what the words fit", async () => {
    const { deps, asked, pace } = depsWith(() => csvAnswer(METADATA));
    const found = await searchBoj("FM08", ["ドル"], deps);
    expect(pace).toHaveBeenCalledTimes(1);
    expect(found).toEqual({
      ok: true,
      value: { total: 1, matches: [expect.objectContaining({ code: "FXERD01", name: "東京市場　ドル・円　スポット　9時時点" })] },
    });
    expect(asked.map((url) => `${url.origin}${url.pathname}?${url.searchParams}`)).toEqual([
      "https://www.stat-search.boj.or.jp/api/v1/getMetadata?format=csv&lang=jp&db=FM08",
    ]);
  });

  it("reads the last line when the body does not end in a newline, and a quoted comma in place", async () => {
    const { deps } = depsWith(() => csvAnswer(METADATA, 1));
    const found = await searchBoj("FM08", ["ユーロ"], deps);
    expect(found.ok && found.value.matches.map((series) => [series.code, series.unit])).toEqual([["FXERD31", "￥／ユーロ"]]);
  });

  it("explains a refusal sent as JSON", async () => {
    const { deps } = depsWith(() => json({ STATUS: 400, MESSAGEID: "M181005E", MESSAGE: "DB名が正しくありません。" }, 400));
    expect(await searchBoj("FM08", [], deps)).toEqual({ ok: false, error: "the Bank of Japan refused the request (status 400): DB名が正しくありません。" });
  });

  it("says so when the answer is not the list the manual describes", async () => {
    const { deps } = depsWith(() => csvAnswer("<html>maintenance</html>"));
    expect(await searchBoj("FM08", [], deps)).toEqual({ ok: false, error: "the list of series has no header the Bank's manual describes" });
    const empty = depsWith(() => new Response(null, { headers: { "content-type": "text/csv" } }));
    expect(await searchBoj("FM08", [], empty.deps)).toMatchObject({ ok: false, error: expect.stringContaining("no body") });
  });

  /** A body that never ends, every chunk the same 4 MiB. */
  function endless(chunk: Uint8Array) {
    const read = { chunks: 0 };
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        read.chunks += 1;
        controller.enqueue(chunk);
      },
    });
    return { read, deps: depsWith(() => new Response(body, { headers: { "content-type": "text/csv" } })).deps };
  }

  it("stops reading a list past the size it reads to", async () => {
    const lineEvery1k = new Uint8Array(4 * 1024 * 1024).fill(0x41).map((byte, index) => (index % 1024 === 1023 ? 0x0a : byte));
    const { read, deps } = endless(lineEvery1k);
    expect(await searchBoj("CO", [], deps)).toEqual({ ok: false, error: "the Bank of Japan's list of series is too large to read" });
    expect(read.chunks).toBeLessThan(70);
  });

  it("stops at a line far longer than a list has, without reading on", async () => {
    const { read, deps } = endless(new Uint8Array(4 * 1024 * 1024).fill(0x41));
    expect(await searchBoj("CO", [], deps)).toEqual({ ok: false, error: "the Bank of Japan's answer is not the list of series its manual describes" });
    expect(read.chunks).toBeLessThan(5);
  });

  it("refuses an overlong line that ends in a later chunk, or within one chunk", async () => {
    const big = (size: number) => new Uint8Array(size).fill(0x41);
    const crossing = new Uint8Array([...big(1100 * 1024), 0x0a]);
    const split = depsWith(() => new Response(chunked(crossing, 900 * 1024), { headers: { "content-type": "text/csv" } }));
    expect(await searchBoj("CO", [], split.deps)).toMatchObject({ ok: false, error: expect.stringContaining("not the list of series") });
    const whole = depsWith(() => new Response(new Uint8Array([...big(1100 * 1024), 0x0a]), { headers: { "content-type": "text/csv" } }));
    expect(await searchBoj("CO", [], whole.deps)).toMatchObject({ ok: false, error: expect.stringContaining("not the list of series") });
  });

  it("reports a network failure", async () => {
    const { deps } = depsWith(() => {
      throw new Error("getaddrinfo ENOTFOUND");
    });
    expect(await searchBoj("FM08", [], deps)).toEqual({ ok: false, error: "the Bank of Japan could not be read: getaddrinfo ENOTFOUND" });
  });
});

const seriesEntry = (code: string, dates: number[]) => ({
  SERIES_CODE: code,
  NAME_OF_TIME_SERIES_J: `name ${code}`,
  UNIT_J: "円",
  FREQUENCY: "MONTHLY",
  LAST_UPDATE: 20261203,
  VALUES: { SURVEY_DATES: dates, VALUES: dates.map((_, index) => index + 1) },
});

const page = (series: unknown[], next: number | null) => json({ STATUS: 200, MESSAGEID: "M181000I", NEXTPOSITION: next, RESULTSET: series });

describe("fetchBoj", () => {
  it("asks for the series by code, in Japanese JSON", async () => {
    const { deps, asked, pace } = depsWith(() => page([seriesEntry("A", [202601])], null));
    const fetched = await fetchBoj({ db: "FM08", codes: ["A", "B%C"] }, deps);
    expect(fetched).toMatchObject({ ok: true, value: { partial: false, series: [{ code: "A", points: [{ date: "202601", value: 1 }] }] } });
    expect(Object.fromEntries(asked[0]?.searchParams ?? [])).toEqual({ format: "json", lang: "jp", db: "FM08", code: "A,B%C" });
    expect(asked[0]?.pathname).toBe("/api/v1/getDataCode");
    expect(pace).toHaveBeenCalledTimes(1);
  });

  it("follows NEXTPOSITION, spacing the pages, and joins a series split across them", async () => {
    const pages = [
      page([seriesEntry("A", [202601])], 2),
      page([seriesEntry("A", [202602]), seriesEntry("B", [202601])], 3),
      page([seriesEntry("C", [202601])], null),
    ];
    const { deps, asked, pace } = depsWith(() => pages.shift() ?? page([], null));
    const fetched = await fetchBoj({ db: "MD02", codes: ["A", "B", "C"] }, deps);
    expect(fetched.ok && fetched.value.series.map((one) => [one.code, one.points.map((point) => point.date)])).toEqual([
      ["A", ["202601", "202602"]],
      ["B", ["202601"]],
      ["C", ["202601"]],
    ]);
    expect(asked.map((url) => url.searchParams.get("startPosition"))).toEqual([null, "2", "3"]);
    expect(pace).toHaveBeenCalledTimes(3);
  });

  it("stops after the most pages one fetch takes, and says only part was taken", async () => {
    const { deps, asked } = depsWith(() => page([seriesEntry("A", [202601])], 5));
    const fetched = await fetchBoj({ db: "MD02", codes: ["A"] }, deps);
    expect(fetched).toMatchObject({ ok: true, value: { partial: true } });
    expect(asked).toHaveLength(MAX_PAGES);
  });

  const mixed = () => json({ STATUS: 400, MESSAGEID: "M181014E", MESSAGE: "指定した系列コードの期種が一致しません。:2番目のコード" }, 400);

  it("fetches series one at a time when the Bank refuses them together as of different frequencies", async () => {
    const { deps, asked, pace } = depsWith((url) => {
      const code = url.searchParams.get("code") ?? "";
      return code.includes(",") ? mixed() : page([seriesEntry(code, [202601])], null);
    });
    const fetched = await fetchBoj({ db: "FM08", codes: ["FXERD01", "FXERM07"] }, deps);
    expect(fetched.ok && fetched.value.series.map((one) => one.code)).toEqual(["FXERD01", "FXERM07"]);
    expect(asked.map((url) => url.searchParams.get("code"))).toEqual(["FXERD01,FXERM07", "FXERD01", "FXERM07"]);
    expect(pace).toHaveBeenCalledTimes(3);
  });

  it("says only part was taken when one of the series taken one at a time was cut short", async () => {
    const { deps } = depsWith((url) => {
      const code = url.searchParams.get("code") ?? "";
      if (code.includes(",")) return mixed();
      return page([seriesEntry(code, [202601])], code === "B" ? 2 : null);
    });
    expect(await fetchBoj({ db: "MD02", codes: ["A", "B"] }, deps)).toMatchObject({ ok: true, value: { partial: true } });
  });

  it("passes on a single series' refusal, and any other refusal of several, without retrying", async () => {
    const single = depsWith(() => mixed());
    expect(await fetchBoj({ db: "FM08", codes: ["A"] }, single.deps)).toEqual({ ok: false, error: expect.stringContaining("期種が一致しません") });
    expect(single.asked).toHaveLength(1);
    const unknown = depsWith(() => json({ STATUS: 400, MESSAGEID: "M181013E", MESSAGE: "指定した系列コードは存在しません。：2番目のコード" }, 400));
    expect(await fetchBoj({ db: "FM08", codes: ["A", "NOPE"] }, unknown.deps)).toEqual({ ok: false, error: expect.stringContaining("存在しません") });
    expect(unknown.asked).toHaveLength(1);
  });

  it("stops at the first series that fails when taken one at a time", async () => {
    const { deps, asked } = depsWith((url) => {
      const code = url.searchParams.get("code") ?? "";
      if (code.includes(",")) return mixed();
      return code === "B" ? json({ STATUS: 400, MESSAGE: "bad B" }, 400) : page([seriesEntry(code, [202601])], null);
    });
    expect(await fetchBoj({ db: "FM08", codes: ["A", "B", "C"] }, deps)).toEqual({
      ok: false,
      error: "the Bank of Japan refused the request (status 400): bad B",
    });
    expect(asked.map((url) => url.searchParams.get("code"))).toEqual(["A,B,C", "A", "B"]);
  });

  it("explains a refusal, and stops at a failure part-way", async () => {
    const refused = depsWith(() => json({ STATUS: 400, MESSAGE: "指定した系列コードは存在しません。：1番目のコード" }, 400));
    expect(await fetchBoj({ db: "FM08", codes: ["NOPE"] }, refused.deps)).toEqual({
      ok: false,
      error: "the Bank of Japan refused the request (status 400): 指定した系列コードは存在しません。：1番目のコード",
    });
    const pages = [page([seriesEntry("A", [202601])], 2), new Response("<html>busy</html>")];
    const broken = depsWith(() => pages.shift() ?? page([], null));
    expect(await fetchBoj({ db: "FM08", codes: ["A"] }, broken.deps)).toMatchObject({
      ok: false,
      error: expect.stringMatching(/^the Bank of Japan could not be read: /),
    });
  });
});
