// @vitest-environment node
import { describe, it, expect } from "vitest";
import { datesFromLines, npmPublishDates, publishedNameOf } from "../../../server/git/insights-deploys-parse";
import { npmDates, readDeploys, type DeploySources, type SourceAnswer } from "../../../server/git/insights-deploys";

const REPO = "o/r";
const packument = (repository: unknown, time: Record<string, unknown>) => ({ name: "pkg", repository, time });

describe("publishedNameOf", () => {
  it("is the name of a public package", () => expect(publishedNameOf(JSON.stringify({ name: "pkg" }))).toBe("pkg"));
  it("is null for a private, nameless or unreadable package.json", () => {
    expect(publishedNameOf(JSON.stringify({ name: "pkg", private: true }))).toBeNull();
    expect(publishedNameOf(JSON.stringify({ version: "1.0.0" }))).toBeNull();
    expect(publishedNameOf("{ not json")).toBeNull();
  });
});

describe("npmPublishDates", () => {
  const time = {
    created: "2026-01-01T00:00:00.000Z",
    modified: "2026-03-01T00:00:00.000Z",
    "1.0.0": "2026-01-01T00:00:01.000Z",
    "1.1.0": "2026-02-01T00:00:00.000Z",
  };

  it("is every version's publish time, without the created and modified keys", () => {
    expect(npmPublishDates(packument("git+https://github.com/o/r.git", time), REPO)).toEqual(["2026-01-01T00:00:01.000Z", "2026-02-01T00:00:00.000Z"]);
  });

  it("accepts the repository in any form npm does, case aside", () => {
    expect(npmPublishDates(packument({ url: "git@github.com:O/R.git" }, time), REPO)).toHaveLength(2);
    expect(npmPublishDates(packument("github:o/r", time), REPO)).toHaveLength(2);
  });

  it("is null for a package that names another repository, or none", () => {
    expect(npmPublishDates(packument("https://github.com/o/other", time), REPO)).toBeNull();
    expect(npmPublishDates(packument(undefined, time), REPO)).toBeNull();
    expect(npmPublishDates("not an object", REPO)).toBeNull();
  });

  it("drops a time that is not one", () => {
    expect(npmPublishDates(packument("o/r", { "1.0.0": "yesterday", "1.0.1": 5, "1.0.2": "2026-01-02T00:00:00Z" }), REPO)).toEqual(["2026-01-02T00:00:00Z"]);
  });
});

describe("datesFromLines", () => {
  it("keeps the timestamps and drops blank and null lines", () => {
    expect(datesFromLines("2026-01-01T00:00:00Z\n\nnull\n2026-02-01T00:00:00Z\n")).toEqual(["2026-01-01T00:00:00Z", "2026-02-01T00:00:00Z"]);
  });
});

describe("npmDates", () => {
  const answer = (status: number, body: unknown) => async () => new Response(JSON.stringify(body), { status });

  it("reads the dates of this repository's package", async () => {
    expect(await npmDates("pkg", REPO, answer(200, packument("o/r", { "1.0.0": "2026-01-01T00:00:00Z" })))).toEqual({ found: ["2026-01-01T00:00:00Z"] });
  });

  it("is absent for an unpublished name or a stranger's package", async () => {
    expect(await npmDates("pkg", REPO, answer(404, {}))).toEqual({ absent: true });
    expect(await npmDates("pkg", REPO, answer(200, packument("x/y", { "1.0.0": "2026-01-01T00:00:00Z" })))).toEqual({ absent: true });
  });

  it("is an error for any other status or a fetch that throws", async () => {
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
