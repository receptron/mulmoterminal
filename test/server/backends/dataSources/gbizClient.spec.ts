// @vitest-environment node
import { describe, it, expect, vi } from "vitest";
import { fetchGbiz, searchGbiz, type GbizDeps } from "../../../../server/backends/dataSources/gbizClient";

const TOKEN = "secret token/+1";
const TOKEN_FORMS = [TOKEN, "secret+token%2F%2B1", encodeURIComponent(TOKEN)];
const NUMBER = "1180301018771";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const infos = (record: Record<string, unknown>) => json({ id: "x", message: "", errors: [], "hojin-infos": [record] });

function depsWith(answer: (url: URL) => Response | Promise<Response>) {
  const asked: { url: URL; headers: Record<string, string> }[] = [];
  const pace = vi.fn(async () => undefined);
  const deps: GbizDeps = {
    fetch: async (url, init) => {
      asked.push({ url: new URL(url), headers: init.headers ?? {} });
      return answer(new URL(url));
    },
    pace,
  };
  return { deps, asked, pace };
}

describe("searchGbiz", () => {
  it("sends the token in the header, never the URL, and lists the companies", async () => {
    const { deps, asked, pace } = depsWith(() => json({ "hojin-infos": [{ corporate_number: NUMBER, name: "トヨタ自動車株式会社" }] }));
    const found = await searchGbiz(TOKEN, { name: "トヨタ" }, deps);
    expect(found).toEqual({ ok: true, value: { companies: [expect.objectContaining({ corporateNumber: NUMBER, name: "トヨタ自動車株式会社" })] } });
    expect(asked[0]?.url.origin + (asked[0]?.url.pathname ?? "")).toBe("https://api.info.gbiz.go.jp/hojin/v2/hojin");
    expect(Object.fromEntries(asked[0]?.url.searchParams ?? [])).toEqual({ name: "トヨタ", limit: "30" });
    expect(asked[0]?.headers["X-hojinInfo-api-token"]).toBe(TOKEN);
    expect(asked[0]?.url.toString()).not.toContain("secret");
    expect(pace).toHaveBeenCalledTimes(1);
  });

  it("searches by corporate number when given one", async () => {
    const { deps, asked } = depsWith(() => json({ "hojin-infos": [] }));
    expect(await searchGbiz(TOKEN, { corporate_number: NUMBER }, deps)).toEqual({ ok: true, value: { companies: [] } });
    expect(asked[0]?.url.searchParams.get("corporate_number")).toBe(NUMBER);
  });

  it("explains a refusal, and an answer that is not JSON, without the token", async () => {
    const refused = depsWith(() => json({ message: `bad token ${TOKEN}`, errors: [] }, 401));
    const refusal = await searchGbiz(TOKEN, { name: "x" }, refused.deps);
    expect(refusal).toEqual({ ok: false, error: "gBizINFO refused the request (status 401): bad token <token>" });
    const html = depsWith(() => new Response("<html>maintenance</html>", { status: 503 }));
    expect(await searchGbiz(TOKEN, { name: "x" }, html.deps)).toEqual({ ok: false, error: "gBizINFO could not be read: the answer (status 503) was not JSON" });
  });

  it("keeps the token out of a network failure that quotes it, in every form", async () => {
    const { deps } = depsWith(() => {
      throw new Error(TOKEN_FORMS.join(" | "));
    });
    const failure = await searchGbiz(TOKEN, { name: "x" }, deps);
    expect(failure.ok).toBe(false);
    TOKEN_FORMS.forEach((form) => expect(JSON.stringify(failure)).not.toContain(form));
  });
});

const PARTS = ["finance", "workplace", "subsidy", "procurement", "patent", "certification", "commendation"];

describe("fetchGbiz", () => {
  it("reads the basic record, then each part in turn, every request paced", async () => {
    const { deps, asked, pace } = depsWith((url) => {
      const part = url.pathname.split("/").pop();
      if (part === NUMBER) return infos({ corporate_number: NUMBER, name: "トヨタ自動車株式会社" });
      return infos({ corporate_number: NUMBER, [part ?? ""]: part === "finance" ? { management_index: [] } : [{ title: part }] });
    });
    const fetched = await fetchGbiz(TOKEN, NUMBER, deps);
    expect(asked.map((one) => one.url.pathname)).toEqual([`/hojin/v2/hojin/${NUMBER}`, ...PARTS.map((part) => `/hojin/v2/hojin/${NUMBER}/${part}`)]);
    expect(asked.every((one) => one.url.searchParams.get("metadata_flg") === "true")).toBe(true);
    expect(pace).toHaveBeenCalledTimes(8);
    expect(fetched.ok && fetched.value.basic.name).toBe("トヨタ自動車株式会社");
    expect(fetched.ok && fetched.value.lists.get("patent")).toEqual({ corporate_number: NUMBER, patent: [{ title: "patent" }] });
    expect(fetched.ok && fetched.value.unread).toEqual([]);
  });

  it("notes a part that could not be read and keeps the rest", async () => {
    const { deps } = depsWith((url) => {
      if (url.pathname.endsWith("/patent")) return json({ message: "Internal Server Error" }, 500);
      return infos({ corporate_number: NUMBER, name: "A" });
    });
    const fetched = await fetchGbiz(TOKEN, NUMBER, deps);
    expect(fetched.ok && fetched.value.unread).toEqual(["patent: gBizINFO refused the request (status 500): Internal Server Error"]);
    expect(fetched.ok && fetched.value.lists.get("patent")).toBeNull();
  });

  it("stops when the basic record is refused or holds no company", async () => {
    const refused = depsWith(() => json({ message: "Not Found" }, 404));
    expect(await fetchGbiz(TOKEN, NUMBER, refused.deps)).toEqual({ ok: false, error: "gBizINFO refused the request (status 404): Not Found" });
    expect(refused.asked).toHaveLength(1);
    const empty = depsWith(() => json({ "hojin-infos": [] }));
    expect(await fetchGbiz(TOKEN, NUMBER, empty.deps)).toEqual({ ok: false, error: `gBizINFO holds no company with corporate number ${NUMBER}` });
  });

  it("keeps the token out of a part's failure", async () => {
    const { deps } = depsWith((url) => (url.pathname.endsWith("/finance") ? json({ message: `token ${TOKEN} expired` }, 403) : infos({ name: "A" })));
    const fetched = await fetchGbiz(TOKEN, NUMBER, deps);
    expect(fetched.ok && fetched.value.unread).toEqual(["finance: gBizINFO refused the request (status 403): token <token> expired"]);
  });
});
