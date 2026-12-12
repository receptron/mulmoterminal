// @vitest-environment node
import { describe, it, expect, vi } from "vitest";
import { fetchCompanies, fetchCompanyFacts, type SecDeps } from "../../../../server/backends/dataSources/secClient";

const CONTACT = "jane@example.com";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

function depsWith(answer: (url: string) => Response | Promise<Response>) {
  const asked: { url: string; headers: Record<string, string> }[] = [];
  const pace = vi.fn(async () => undefined);
  const deps: SecDeps = {
    fetch: async (url, init) => {
      asked.push({ url, headers: init.headers ?? {} });
      return answer(url);
    },
    pace,
  };
  return { deps, asked, pace };
}

describe("fetchCompanies", () => {
  it("names the user's contact in the User-Agent, one paced request", async () => {
    const { deps, asked, pace } = depsWith(() => json({ "0": { cik_str: 320193, ticker: "AAPL", title: "Apple Inc." } }));
    expect(await fetchCompanies(CONTACT, deps)).toEqual({ ok: true, value: [{ cik: "320193", tickers: ["AAPL"], name: "Apple Inc." }] });
    expect(asked).toEqual([
      { url: "https://www.sec.gov/files/company_tickers.json", headers: { "User-Agent": "MulmoTerminal jane@example.com", Accept: "application/json" } },
    ]);
    expect(pace).toHaveBeenCalledTimes(1);
  });

  it("asks nothing when the contact is not an email address", async () => {
    const { deps, asked } = depsWith(() => json({}));
    const result = await fetchCompanies("not an", deps);
    expect(result).toEqual({ ok: false, error: expect.stringContaining("the SEC EDGAR contact is not an email address.") });
    expect(asked).toHaveLength(0);
  });

  it("explains a refusal, and keeps the contact out of a failure that quotes it", async () => {
    const forbidden = depsWith(() => new Response("<html>Undeclared Automated Tool</html>", { status: 403 }));
    const refused = await fetchCompanies(CONTACT, forbidden.deps);
    expect(refused).toEqual({ ok: false, error: expect.stringContaining("SEC EDGAR refused the request (status 403)") });
    const failing = depsWith(() => {
      throw new Error(`socket closed for MulmoTerminal ${CONTACT}`);
    });
    const failed = await fetchCompanies(CONTACT, failing.deps);
    expect(failed.ok).toBe(false);
    expect(JSON.stringify(failed)).not.toContain(CONTACT);
  });
});

describe("fetchCompanyFacts", () => {
  it("reads the padded CIK's facts", async () => {
    const { deps, asked } = depsWith(() => json({ cik: 320193, entityName: "Apple Inc.", facts: {} }));
    expect(await fetchCompanyFacts(CONTACT, "320193", deps)).toEqual({ ok: true, value: { cik: "320193", name: "Apple Inc.", facts: [] } });
    expect(asked[0]?.url).toBe("https://data.sec.gov/api/xbrl/companyfacts/CIK0000320193.json");
  });

  it("says a CIK without XBRL data has none, rather than that the answer was not JSON", async () => {
    const { deps } = depsWith(() => new Response("<?xml version='1.0'?><Error><Code>NoSuchKey</Code></Error>", { status: 404 }));
    expect(await fetchCompanyFacts(CONTACT, "1", deps)).toEqual({
      ok: false,
      error: "SEC EDGAR has no XBRL financial data for that CIK (status 404): the company may not file XBRL, or the CIK is wrong",
    });
  });

  it("refuses a 200 that holds no facts, and one that is not JSON", async () => {
    expect(await fetchCompanyFacts(CONTACT, "1", depsWith(() => json({ cik: 1 })).deps)).toEqual({
      ok: false,
      error: "SEC EDGAR's answer holds no XBRL facts",
    });
    const html = await fetchCompanyFacts(CONTACT, "1", depsWith(() => new Response("<html>", { status: 200 })).deps);
    expect(html).toEqual({ ok: false, error: "SEC EDGAR could not be read: the answer (status 200) was not JSON" });
  });
});
