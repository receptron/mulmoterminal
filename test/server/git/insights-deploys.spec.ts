// @vitest-environment node
import { afterEach, beforeEach, describe, it, expect, vi } from "vitest";
import { npmHistoryOf, publishedNameOf, releaseDatesOf, tagDateOf, tagDatesOf, utcInstant } from "../../../server/git/insights-deploys-parse";
import {
  npmDates,
  packageJsonOf,
  readDeploys,
  releaseArgs,
  releaseDates,
  tagArgs,
  tagDates,
  type DeploySources,
  type SourceAnswer,
} from "../../../server/git/insights-deploys";

const ghRuns: string[][] = [];
let ghAnswer: { ok: boolean; stdout: string; stderr: string } = { ok: true, stdout: "", stderr: "" };

vi.mock("../../../server/git/spawn-collect", () => ({
  spawnCollect: async (_command: string, args: string[]) => {
    ghRuns.push(args);
    return ghAnswer;
  },
}));

beforeEach(() => {
  ghRuns.length = 0;
  ghAnswer = { ok: true, stdout: "", stderr: "" };
});

const REPO = "o/r";
const packument = (repository: unknown, time: unknown, versions: unknown = {}) => ({ name: "pkg", repository, time, versions });

describe("utcInstant", () => {
  it("reads Z and numeric offsets as UTC", () => {
    expect(utcInstant("2026-01-31T23:30:00-05:00")).toBe("2026-02-01T04:30:00.000Z");
    expect(utcInstant("2026-01-01T00:00:00Z")).toBe("2026-01-01T00:00:00.000Z");
  });
  it("is null for anything that is not an ISO instant", () => {
    [null, 5, "", "yesterday", "2026-01-01", "2026-01-01T00:00:00"].forEach((value) => expect(utcInstant(value)).toBeNull());
  });
});

describe("publishedNameOf", () => {
  it("is the name of a public package", () => expect(publishedNameOf(JSON.stringify({ name: "pkg" }))).toBe("pkg"));
  it("is null for a private, nameless or unreadable package.json", () => {
    expect(publishedNameOf(JSON.stringify({ name: "pkg", private: true }))).toBeNull();
    expect(publishedNameOf(JSON.stringify({ version: "1.0.0" }))).toBeNull();
    expect(publishedNameOf("{ not json")).toBeNull();
  });
});

describe("npmHistoryOf", () => {
  const time = {
    created: "2026-01-01T00:00:00.000Z",
    modified: "2026-03-01T00:00:00.000Z",
    "1.0.0": "2026-01-01T00:00:01.000Z",
    "1.1.0": "2026-02-01T00:00:00.000Z",
  };
  const versions = { "1.0.0": {}, "1.1.0": {} };

  it("is every version's publish time, without the created, modified and unpublished keys", () => {
    expect(npmHistoryOf(packument("git+https://github.com/o/r.git", time, versions), REPO)).toEqual({
      dates: ["2026-01-01T00:00:01.000Z", "2026-02-01T00:00:00.000Z"],
    });
    expect(npmHistoryOf(packument("o/r", { unpublished: { time: "2026-01-01T00:00:00Z" } }), REPO)).toEqual({ dates: [] });
  });

  it("counts a version published and since unpublished, which keeps its time", () => {
    expect(npmHistoryOf(packument("o/r", { "0.9.0": "2025-12-01T00:00:00Z", "1.0.0": "2026-01-01T00:00:00Z" }, { "1.0.0": {} }), REPO)).toEqual({
      dates: ["2025-12-01T00:00:00.000Z", "2026-01-01T00:00:00.000Z"],
    });
  });

  it("accepts the repository in any form npm does, case aside", () => {
    expect(npmHistoryOf(packument({ url: "git@github.com:O/R.git" }, time, versions), REPO)).toHaveProperty("dates");
    expect(npmHistoryOf(packument("github:o/r", time, versions), REPO)).toHaveProperty("dates");
  });

  it("is foreign for a package that names another repository, or none", () => {
    expect(npmHistoryOf(packument("https://github.com/o/other", time, versions), REPO)).toEqual({ foreign: true });
    expect(npmHistoryOf(packument(undefined, time, versions), REPO)).toEqual({ foreign: true });
    expect(npmHistoryOf("not an object", REPO)).toEqual({ foreign: true });
  });

  it("is unreadable when this repository's package has versions without readable times", () => {
    expect(npmHistoryOf(packument("o/r", undefined, versions), REPO)).toHaveProperty("unreadable");
    expect(npmHistoryOf(packument("o/r", { "1.0.0": "2026-01-01T00:00:00Z" }, versions), REPO)).toHaveProperty("unreadable");
    expect(npmHistoryOf(packument("o/r", { ...time, "1.2.0": "yesterday" }, versions), REPO)).toHaveProperty("unreadable");
  });
});

describe("releaseDatesOf", () => {
  it("is the dates of the published releases, drafts left out, as UTC", () => {
    const lines = [
      { draft: false, published_at: "2026-01-31T23:30:00-05:00" },
      { draft: true, published_at: null },
      { draft: false, published_at: "2026-03-01T00:00:00Z" },
    ];
    expect(releaseDatesOf(`${lines.map((line) => JSON.stringify(line)).join("\n")}\n`)).toEqual(["2026-02-01T04:30:00.000Z", "2026-03-01T00:00:00.000Z"]);
    expect(releaseDatesOf("")).toEqual([]);
  });
  it("is null for a line that does not read, or a published release without a date", () => {
    expect(releaseDatesOf("{not json")).toBeNull();
    expect(releaseDatesOf(JSON.stringify({ draft: false, published_at: null }))).toBeNull();
    expect(releaseDatesOf("5")).toBeNull();
  });
});

describe("tagDateOf", () => {
  it("dates an annotated tag by its tagger, falling back to its commit, and a lightweight one by its commit", () => {
    const annotated = { __typename: "Tag", tagger: { date: "2007-02-12T18:17:19-05:00" }, target: { committedDate: "2007-01-01T00:00:00Z" } };
    expect(tagDateOf(annotated)).toEqual({ at: "2007-02-12T23:17:19.000Z" });
    expect(tagDateOf({ ...annotated, tagger: null })).toEqual({ at: "2007-01-01T00:00:00.000Z" });
    expect(tagDateOf({ __typename: "Commit", committedDate: "2026-01-01T09:00:00+09:00" })).toEqual({ at: "2026-01-01T00:00:00.000Z" });
  });
  it("is undated for a tag on a tree or blob, or a tag of a tag with no tagger", () => {
    expect(tagDateOf({ __typename: "Tree" })).toEqual({ undated: true });
    expect(tagDateOf(null)).toEqual({ undated: true });
    expect(tagDateOf({ __typename: "Tag", tagger: null, target: {} })).toEqual({ undated: true });
  });
  it("is malformed for a date given that does not read", () => {
    expect(tagDateOf({ __typename: "Commit", committedDate: "yesterday" })).toEqual({ malformed: true });
    expect(tagDateOf({ __typename: "Tag", tagger: { date: 5 }, target: { committedDate: "2026-01-01T00:00:00Z" } })).toEqual({ malformed: true });
    expect(tagDateOf({ __typename: "Tag", tagger: null, target: { committedDate: "never" } })).toEqual({ malformed: true });
  });
  it("reads one target per line, drops the undated, and fails on a malformed date anywhere", () => {
    const commit = JSON.stringify({ __typename: "Commit", committedDate: "2026-01-01T00:00:00Z" });
    const broken = JSON.stringify({ __typename: "Commit", committedDate: "yesterday" });
    expect(tagDatesOf(`${commit}\n${JSON.stringify({ __typename: "Tree" })}\n`)).toEqual(["2026-01-01T00:00:00.000Z"]);
    expect(tagDatesOf(`${commit}\n${broken}\n`)).toBeNull();
    expect(tagDatesOf(broken)).toBeNull();
    expect(tagDatesOf("{not json")).toBeNull();
  });
});

describe("the GitHub sources", () => {
  it("reads the root package.json, telling a missing one from a failure", async () => {
    ghAnswer = { ok: true, stdout: '{"name":"pkg"}\n', stderr: "" };
    expect(await packageJsonOf(REPO)).toEqual({ text: '{"name":"pkg"}\n' });
    expect(ghRuns[0]).toEqual(expect.arrayContaining(["repos/o/r/contents/package.json", "Accept: application/vnd.github.raw+json"]));
    ghAnswer = { ok: false, stdout: "", stderr: "gh: Not Found (HTTP 404)" };
    expect(await packageJsonOf(REPO)).toEqual({ text: null });
    ghAnswer = { ok: false, stdout: "", stderr: "gh: Server Error (HTTP 502)" };
    expect(await packageJsonOf(REPO)).toEqual({ error: "gh: Server Error (HTTP 502)" });
  });

  it("pages through every release and hands each line to the parser", async () => {
    expect(releaseArgs(REPO)).toEqual(expect.arrayContaining(["--paginate", "repos/o/r/releases?per_page=100"]));
    ghAnswer = {
      ok: true,
      stdout: `${JSON.stringify({ draft: true, published_at: null })}\n${JSON.stringify({ draft: false, published_at: "2026-01-01T00:00:00Z" })}\n`,
      stderr: "",
    };
    expect(await releaseDates(REPO)).toEqual({ found: ["2026-01-01T00:00:00.000Z"] });
    ghAnswer = { ok: true, stdout: JSON.stringify({ draft: true, published_at: null }), stderr: "" };
    expect(await releaseDates(REPO)).toEqual({ absent: true });
    ghAnswer = { ok: true, stdout: "{not json", stderr: "" };
    expect(await releaseDates(REPO)).toHaveProperty("error");
    ghAnswer = { ok: false, stdout: "", stderr: "rate limited" };
    expect(await releaseDates(REPO)).toEqual({ error: "rate limited" });
  });

  it("pages through every tag of the repository and dates each one", async () => {
    const args = tagArgs(REPO);
    expect(args).toEqual(expect.arrayContaining(["graphql", "--paginate", "owner=o", "name=r"]));
    const query = args.find((arg) => arg.startsWith("query=")) ?? "";
    expect(query).toContain("after:$endCursor");
    expect(query).toContain("pageInfo{hasNextPage endCursor}");
    ghAnswer = { ok: true, stdout: `${JSON.stringify({ __typename: "Tag", tagger: { date: "2007-02-12T18:17:19-05:00" } })}\n`, stderr: "" };
    expect(await tagDates(REPO)).toEqual({ found: ["2007-02-12T23:17:19.000Z"] });
  });
});

describe("the npm registry request", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("asks the registry for the whole document of a scoped name, refusing redirects", async () => {
    const asked: { url: string; redirect: unknown }[] = [];
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      asked.push({ url, redirect: init.redirect });
      return new Response(JSON.stringify(packument("o/r", {})), { status: 200 });
    });
    expect(await npmDates("@s/p", REPO)).toEqual({ absent: true });
    expect(asked).toEqual([{ url: "https://registry.npmjs.org/@s%2fp", redirect: "error" }]);
  });

  it("refuses a document larger than the cap without reading it", async () => {
    const tooLarge = String(64 * 1024 * 1024 + 1);
    vi.stubGlobal("fetch", async () => new Response("{}", { status: 200, headers: { "content-length": tooLarge } }));
    expect(await npmDates("pkg", REPO)).toHaveProperty("error");
  });
});

describe("npmDates", () => {
  const answer = (status: number, body: unknown) => async () => new Response(JSON.stringify(body), { status });

  it("reads the dates of this repository's package", async () => {
    expect(await npmDates("pkg", REPO, answer(200, packument("o/r", { "1.0.0": "2026-01-01T00:00:00Z" }, { "1.0.0": {} })))).toEqual({
      found: ["2026-01-01T00:00:00.000Z"],
    });
  });

  it("is absent for an unpublished name, a stranger's package, or one with no versions", async () => {
    expect(await npmDates("pkg", REPO, answer(404, {}))).toEqual({ absent: true });
    expect(await npmDates("pkg", REPO, answer(200, packument("x/y", { "1.0.0": "2026-01-01T00:00:00Z" })))).toEqual({ absent: true });
    expect(await npmDates("pkg", REPO, answer(200, packument("o/r", {})))).toEqual({ absent: true });
  });

  it("is an error for this repository's package with an unreadable history, any other status, or a fetch that throws", async () => {
    expect(await npmDates("pkg", REPO, answer(200, packument("o/r", undefined, { "1.0.0": {} })))).toHaveProperty("error");
    expect(await npmDates("pkg", REPO, answer(500, {}))).toHaveProperty("error");
    expect(
      await npmDates("pkg", REPO, async () => {
        throw new Error("offline");
      }),
    ).toHaveProperty("error");
  });
});

describe("readDeploys", () => {
  const found = (at: string): SourceAnswer => ({ found: [at] });
  const absent: SourceAnswer = { absent: true };
  const sources = (over: Partial<DeploySources>): { sources: DeploySources; asked: string[] } => {
    const asked: string[] = [];
    const record = (name: string, answer: SourceAnswer) => async (): Promise<SourceAnswer> => {
      asked.push(name);
      return answer;
    };
    return {
      asked,
      sources: {
        packageJson: async () => ({ text: JSON.stringify({ name: "pkg" }) }),
        npm: record("npm", found("2026-01-01T00:00:00Z")),
        releases: record("releases", found("2026-02-01T00:00:00Z")),
        tags: record("tags", found("2026-03-01T00:00:00Z")),
        ...over,
      },
    };
  };

  it("counts npm publishes when the package is this repository's", async () => {
    const { sources: s, asked } = sources({});
    expect(await readDeploys(REPO, s)).toEqual({ ok: true, deploys: { source: "npm", name: "pkg", at: ["2026-01-01T00:00:00Z"] } });
    expect(asked).toEqual(["npm"]);
  });

  it("falls to the releases when there is no package, a private one, or npm has none", async () => {
    const noPackage = sources({ packageJson: async () => ({ text: null }) });
    expect(await readDeploys(REPO, noPackage.sources)).toMatchObject({ deploys: { source: "releases", name: null } });
    expect(noPackage.asked).toEqual(["releases"]);
    const privatePackage = sources({ packageJson: async () => ({ text: JSON.stringify({ name: "pkg", private: true }) }) });
    expect(await readDeploys(REPO, privatePackage.sources)).toMatchObject({ deploys: { source: "releases" } });
    const npmNone = sources({ npm: async () => absent });
    expect(await readDeploys(REPO, npmNone.sources)).toMatchObject({ deploys: { source: "releases" } });
  });

  it("falls to the tags, and to none", async () => {
    expect(await readDeploys(REPO, sources({ packageJson: async () => ({ text: null }), releases: async () => absent }).sources)).toMatchObject({
      deploys: { source: "tags", at: ["2026-03-01T00:00:00Z"] },
    });
    const nothing = sources({ packageJson: async () => ({ text: null }), releases: async () => absent, tags: async () => absent });
    expect(await readDeploys(REPO, nothing.sources)).toEqual({ ok: true, deploys: { source: "none", name: null, at: [] } });
  });

  it("stops at a source that fails instead of counting the next one", async () => {
    const npmDown = sources({ npm: async () => ({ error: "registry down" }) });
    expect(await readDeploys(REPO, npmDown.sources)).toEqual({ ok: false, error: "registry down" });
    expect(npmDown.asked).toEqual([]);
    const packageDown = sources({ packageJson: async () => ({ error: "gh down" }) });
    expect(await readDeploys(REPO, packageDown.sources)).toEqual({ ok: false, error: "gh down" });
    const releasesDown = sources({ packageJson: async () => ({ text: null }), releases: async () => ({ error: "rate limited" }) });
    expect(await readDeploys(REPO, releasesDown.sources)).toEqual({ ok: false, error: "rate limited" });
    expect(releasesDown.asked).toEqual([]);
    const tagsDown = sources({ packageJson: async () => ({ text: null }), releases: async () => absent, tags: async () => ({ error: "gh down" }) });
    expect(await readDeploys(REPO, tagsDown.sources)).toEqual({ ok: false, error: "gh down" });
  });
});
