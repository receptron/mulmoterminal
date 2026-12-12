// @vitest-environment node
import { describe, it, expect, vi } from "vitest";
import { fetchFred, searchFred, type FredDeps } from "../../../../server/backends/dataSources/fredClient";

const KEY = "secret key/+1";
const KEY_FORMS = [KEY, "secret+key%2F%2B1", encodeURIComponent(KEY)];

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const seriesOf = (id: string, notes = "") => ({ seriess: [{ id, title: `${id} title`, units: "Percent", frequency: "Monthly", notes }] });

function depsWith(answer: (url: URL) => Response | Promise<Response>) {
  const asked: URL[] = [];
  const pace = vi.fn(async () => undefined);
  const deps: FredDeps = {
    fetch: async (url) => {
      asked.push(new URL(url));
      return answer(new URL(url));
    },
    pace,
  };
  return { deps, asked, pace };
}

const byPath = (url: URL): Response => {
  const id = url.searchParams.get("series_id") ?? "";
  if (url.pathname.endsWith("/series")) return json(seriesOf(id));
  return json({ observations: [{ date: "2024-01-01", value: "1" }] });
};

describe("searchFred", () => {
  it("lists what fits, one paced request", async () => {
    const { deps, asked, pace } = depsWith(() => json({ count: 3, ...seriesOf("UNRATE") }));
    expect(await searchFred(KEY, "unemployment", deps)).toEqual({
      ok: true,
      value: { total: 3, series: [expect.objectContaining({ id: "UNRATE", title: "UNRATE title" })] },
    });
    expect(asked[0]?.pathname).toBe("/fred/series/search");
    expect(pace).toHaveBeenCalledTimes(1);
  });

  it("quotes FRED's refusal, and keeps the key out of it in every form", async () => {
    const refused = depsWith(() => json({ error_code: 400, error_message: `Bad Request. api_key ${KEY_FORMS.join(" ")} is not registered.` }, 400));
    const result = await searchFred(KEY, "x", refused.deps);
    expect(result.ok).toBe(false);
    expect(JSON.stringify(result)).toContain("FRED refused the request (status 400): Bad Request. api_key <API key>");
    KEY_FORMS.forEach((form) => expect(JSON.stringify(result)).not.toContain(form));
  });

  it("keeps the key out of a network failure that quotes the URL", async () => {
    const { deps } = depsWith((url) => {
      throw new Error(`fetch failed for ${url.toString()}`);
    });
    const result = await searchFred(KEY, "x", deps);
    expect(result.ok).toBe(false);
    KEY_FORMS.forEach((form) => expect(JSON.stringify(result)).not.toContain(form));
  });
});

describe("fetchFred", () => {
  it("describes and then observes each series in turn, every request paced, years passed on", async () => {
    const { deps, asked, pace } = depsWith(byPath);
    const fetched = await fetchFred(KEY, ["UNRATE", "CPIAUCSL"], [2020, 2024], deps);
    expect(asked.map((url) => `${url.pathname} ${url.searchParams.get("series_id")}`)).toEqual([
      "/fred/series UNRATE",
      "/fred/series/observations UNRATE",
      "/fred/series CPIAUCSL",
      "/fred/series/observations CPIAUCSL",
    ]);
    expect(asked[1]?.searchParams.get("observation_start")).toBe("2020-01-01");
    expect(pace).toHaveBeenCalledTimes(4);
    expect(fetched.ok && fetched.value.map(({ series, points }) => [series.id, points.length])).toEqual([
      ["UNRATE", 1],
      ["CPIAUCSL", 1],
    ]);
  });

  it("fails as a whole when one series cannot be read, naming it and stopping there", async () => {
    const { deps, asked } = depsWith((url) =>
      url.searchParams.get("series_id") === "NOPE" ? json({ error_code: 400, error_message: "Bad Request.  The series does not exist." }, 400) : byPath(url),
    );
    expect(await fetchFred(KEY, ["UNRATE", "NOPE", "GDP"], null, deps)).toEqual({
      ok: false,
      error: "NOPE: FRED refused the request (status 400): Bad Request.  The series does not exist.",
    });
    expect(asked.some((url) => url.searchParams.get("series_id") === "GDP")).toBe(false);
  });

  it("fails when FRED describes some other series than the one asked for", async () => {
    const { deps } = depsWith((url) => (url.pathname.endsWith("/series") ? json(seriesOf("OTHER")) : byPath(url)));
    expect(await fetchFred(KEY, ["UNRATE"], null, deps)).toEqual({ ok: false, error: "FRED has no series UNRATE" });
  });

  it("keeps the key out of an observation failure", async () => {
    const { deps } = depsWith((url) => (url.pathname.endsWith("/observations") ? json({ error_message: `key ${KEY} expired` }, 400) : byPath(url)));
    const fetched = await fetchFred(KEY, ["UNRATE"], null, deps);
    expect(fetched).toEqual({ ok: false, error: "UNRATE: FRED refused the request (status 400): key <API key> expired" });
  });
});
