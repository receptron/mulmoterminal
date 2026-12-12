// @vitest-environment node
import { describe, it, expect, vi } from "vitest";
import { fetchHoujinNumbers, searchHoujinByName, type HoujinDeps } from "../../../../server/backends/dataSources/houjinClient";
import { ROW_CURRENT, answerCsv } from "./houjinFixtures";

const KEY = "KAPPID1234567";

function depsWith(answer: (url: string) => Response | Promise<Response>) {
  const asked: string[] = [];
  const pace = vi.fn(async () => undefined);
  const deps: HoujinDeps = {
    fetch: async (url) => {
      asked.push(url);
      return answer(url);
    },
    pace,
  };
  return { deps, asked, pace };
}

const csv = (text: string, status = 200) => new Response(text, { status, headers: { "content-type": "text/csv; charset=UTF-8" } });

describe("houjinClient", () => {
  it("reads a name search's CSV, one paced request", async () => {
    const { deps, asked, pace } = depsWith(() => csv(answerCsv([ROW_CURRENT])));
    const answer = await searchHoujinByName(KEY, "商号", deps);
    expect(answer.ok && answer.value.records).toHaveLength(1);
    expect(asked).toHaveLength(1);
    expect(asked[0]).toContain("/4/name?id=KAPPID1234567&name=");
    expect(pace).toHaveBeenCalledTimes(1);
  });

  it("asks for the numbers with or without history", async () => {
    const { deps, asked } = depsWith(() => csv(answerCsv([ROW_CURRENT])));
    await fetchHoujinNumbers(KEY, ["8040001999013"], true, deps);
    expect(asked[0]).toContain("/4/num?id=KAPPID1234567&number=8040001999013&type=02&history=1");
  });

  it.each([
    [400, "180,検索結果件数が多いため結果をお返しできません。", "refused the request: 検索結果件数が多いため結果をお返しできません。 (error 180)"],
    [400, "<html>", "refused the request: status 400"],
    [403, "", "is limiting this application ID after many requests (status 403)"],
    [404, "<html>Not Found</html>", "did not accept the application ID (status 404)"],
    [500, "", "could not answer (status 500)"],
  ])("explains a %i", async (status, body, says) => {
    const { deps } = depsWith(() => csv(body, status));
    const answer = await searchHoujinByName(KEY, "商号", deps);
    expect(answer).toEqual({ ok: false, error: expect.stringContaining(says) });
  });

  it("refuses a 200 that is not its CSV", async () => {
    const { deps } = depsWith(() => csv("<html>maintenance</html>"));
    expect(await fetchHoujinNumbers(KEY, ["8040001999013"], false, deps)).toEqual({
      ok: false,
      error: "The corporate-number Web-API could not be read: the answer (status 200) was not its CSV",
    });
  });

  it("keeps the application ID out of a failure that quotes the URL", async () => {
    const { deps } = depsWith((url) => {
      throw new Error(`connect failed for ${url}`);
    });
    const answer = await fetchHoujinNumbers(KEY, ["8040001999013"], false, deps);
    expect(answer.ok).toBe(false);
    expect(JSON.stringify(answer)).not.toContain(KEY);
    expect(JSON.stringify(answer)).toContain("<application id>");
  });
});
