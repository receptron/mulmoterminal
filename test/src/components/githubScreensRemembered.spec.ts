// Coming back to a GitHub screen shows what the page last read at once, and reads again behind it.
import { describe, it, expect, vi } from "vitest";
import { ref } from "vue";
import { mount, flushPromises } from "@vue/test-utils";

vi.mock("../../../src/composables/useGithubView", () => ({
  useGithubView: () => ({ isOpen: ref(true), close: vi.fn() }),
}));

const GithubPane = (await import("../../../src/components/GithubPane.vue")).default;
const RepoInsightsPicker = (await import("../../../src/components/RepoInsightsPicker.vue")).default;

type Route = Record<string, unknown> | "fail" | "hang";

/** Answers each path from `routes` (matched by substring); a path no route names answers an empty list. */
function serve(routes: Record<string, Route>): void {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const path = String(input);
      const match = Object.entries(routes).find(([key]) => path.includes(key))?.[1] ?? { repos: [] };
      if (match === "hang") return new Promise<Response>(() => undefined);
      if (match === "fail") return new Response("{}", { status: 500 });
      return new Response(JSON.stringify(match));
    }),
  );
}

const pr = (number: number, title: string) => ({
  number,
  title,
  author: "a",
  updatedAt: new Date().toISOString(),
  isDraft: false,
  url: `u${number}`,
  review: null,
  ci: "none",
});
const issue = (number: number, title: string) => ({ number, title, author: "a", updatedAt: new Date().toISOString(), url: `i${number}`, labels: [] });

describe("GithubPane", () => {
  const lists = {
    "/api/prs": { repos: [{ repo: "octo/a", prs: [pr(1, "first pr")] }] },
    "/api/issues": { repos: [{ repo: "octo/a", issues: [issue(2, "an issue")] }] },
  };

  it("shows the last lists at once on a second visit, while it reads again", async () => {
    serve(lists);
    mount(GithubPane).unmount();
    await flushPromises();
    serve({ "/api/prs": "hang", "/api/issues": "hang" });
    const again = mount(GithubPane);
    await flushPromises();
    expect(again.find('[data-testid="github-loading"]').exists()).toBe(false);
    expect(again.text()).toContain("first pr");
    expect(again.text()).toContain("an issue");
    expect(again.get('[data-testid="github-refresh"]').attributes("aria-busy")).toBe("true");
  });

  it("replaces both lists with the new answer, and remembers that one for the next visit", async () => {
    serve(lists);
    mount(GithubPane).unmount();
    await flushPromises();
    serve({
      "/api/prs": { repos: [{ repo: "octo/a", prs: [pr(3, "newer pr")] }] },
      "/api/issues": { repos: [{ repo: "octo/a", issues: [issue(5, "newer issue")] }] },
    });
    const again = mount(GithubPane);
    await flushPromises();
    expect(again.text()).toContain("newer pr");
    expect(again.text()).not.toContain("first pr");
    expect(again.text()).toContain("newer issue");
    expect(again.text()).not.toContain("an issue");
    again.unmount();
    serve({ "/api/prs": "hang", "/api/issues": "hang" });
    const third = mount(GithubPane);
    await flushPromises();
    expect(third.text()).toContain("newer pr");
    expect(third.text()).toContain("newer issue");
    expect(third.text()).not.toContain("first pr");
    expect(third.text()).not.toContain("an issue");
  });

  it("keeps a section's rows beside its error when reading it again fails, and the other section's answer", async () => {
    serve(lists);
    const pane = mount(GithubPane);
    await flushPromises();
    serve({ "/api/prs": "fail", "/api/issues": { repos: [{ repo: "octo/a", issues: [issue(4, "a newer issue")] }] } });
    await pane.get('[data-testid="github-refresh"]').trigger("click");
    await flushPromises();
    expect(pane.text()).toContain("HTTP 500");
    expect(pane.text()).toContain("first pr");
    expect(pane.text()).toContain("a newer issue");
  });

  it("remembers nothing from a failed read: the next visit waits for an answer", async () => {
    serve({ "/api/prs": "fail", "/api/issues": "fail" });
    mount(GithubPane).unmount();
    await flushPromises();
    serve({ "/api/prs": "hang", "/api/issues": "hang" });
    const again = mount(GithubPane);
    await flushPromises();
    expect(again.find('[data-testid="github-loading"]').exists()).toBe(true);
  });
});

describe("RepoInsightsPicker", () => {
  const repos = { repos: [{ repo: "octo/hello", syncedAt: null }] };

  it("shows the last repo list at once on a second visit", async () => {
    serve({ "/api/github/insights/repos": repos });
    mount(RepoInsightsPicker).unmount();
    await flushPromises();
    serve({ "/api/github/insights/repos": "hang" });
    const again = mount(RepoInsightsPicker);
    await flushPromises();
    expect(again.find('[data-testid="github-loading"]').exists()).toBe(false);
    expect(again.get('[data-testid="insights-repos"]').text()).toContain("octo/hello");
  });

  it("keeps the last list beside the error when reading it again fails", async () => {
    serve({ "/api/github/insights/repos": repos });
    mount(RepoInsightsPicker).unmount();
    await flushPromises();
    serve({ "/api/github/insights/repos": "fail" });
    const again = mount(RepoInsightsPicker);
    await flushPromises();
    expect(again.text()).toContain("Could not load the insights.");
    expect(again.get('[data-testid="insights-repos"]').text()).toContain("octo/hello");
    expect(again.text()).not.toContain("No GitHub repository yet");
  });

  it("says there is no repository only after an answer with none", async () => {
    serve({ "/api/github/insights/repos": { repos: [] } });
    const picker = mount(RepoInsightsPicker);
    await flushPromises();
    expect(picker.text()).toContain("No GitHub repository yet");
    expect(picker.find('[data-testid="insights-repos"]').exists()).toBe(false);
  });
});

/** A fetch whose answers the test releases, per path, in the order it chooses. */
function heldFetch(): { release: (path: string, body: unknown, which?: "oldest" | "newest") => void } {
  const waiting: { path: string; resolve: (response: Response) => void }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn((input: RequestInfo | URL) => new Promise<Response>((resolve) => waiting.push({ path: String(input), resolve }))),
  );
  return {
    release(path, body, which = "oldest") {
      const matches = (entry: { path: string }) => entry.path.includes(path);
      const at = which === "oldest" ? waiting.findIndex(matches) : waiting.map(matches).lastIndexOf(true);
      if (at < 0) throw new Error(`nothing waiting on ${path}`);
      const [entry] = waiting.splice(at, 1);
      entry?.resolve(new Response(JSON.stringify(body)));
    },
  };
}

describe("GithubPane: what is remembered", () => {
  const prsOf = (title: string) => ({ repos: [{ repo: "octo/a", prs: [pr(1, title)] }] });

  it("treats an unreadable 200 as a failure: the rows stay, and the next visit still has them", async () => {
    serve({ "/api/prs": prsOf("good pr"), "/api/issues": { repos: [] } });
    const pane = mount(GithubPane);
    await flushPromises();
    serve({ "/api/prs": { nothing: true }, "/api/issues": { repos: [] } });
    await pane.get('[data-testid="github-refresh"]').trigger("click");
    await flushPromises();
    expect(pane.text()).toContain("unreadable response");
    expect(pane.text()).toContain("good pr");
    pane.unmount();
    serve({ "/api/prs": "hang", "/api/issues": "hang" });
    const again = mount(GithubPane);
    await flushPromises();
    expect(again.text()).toContain("good pr");
  });

  it("keeps the issues beside their error when only the issues fail, and takes the new PRs", async () => {
    serve({ "/api/prs": prsOf("old pr"), "/api/issues": { repos: [{ repo: "octo/a", issues: [issue(2, "kept issue")] }] } });
    const pane = mount(GithubPane);
    await flushPromises();
    serve({ "/api/prs": prsOf("new pr"), "/api/issues": "fail" });
    await pane.get('[data-testid="github-refresh"]').trigger("click");
    await flushPromises();
    expect(pane.text()).toContain("new pr");
    expect(pane.text()).toContain("kept issue");
    expect(pane.text()).toContain("HTTP 500");
  });

  it("never lets an earlier visit's late answer replace a later visit's", async () => {
    const held = heldFetch();
    const first = mount(GithubPane);
    first.unmount();
    const second = mount(GithubPane);
    await flushPromises();
    ["/api/prs", "/api/issues", "/api/repo-dirs"].forEach((path) => held.release(path, path === "/api/prs" ? prsOf("newer pr") : { repos: [] }, "newest"));
    await flushPromises();
    second.unmount();
    ["/api/prs", "/api/issues", "/api/repo-dirs"].forEach((path) => held.release(path, path === "/api/prs" ? prsOf("older pr") : { repos: [] }));
    await flushPromises();
    serve({ "/api/prs": "hang", "/api/issues": "hang" });
    const third = mount(GithubPane);
    await flushPromises();
    expect(third.text()).toContain("newer pr");
    expect(third.text()).not.toContain("older pr");
  });

  it("says nothing is configured while reading again, when that was the last answer", async () => {
    serve({ "/api/prs": { repos: [] }, "/api/issues": { repos: [] } });
    mount(GithubPane).unmount();
    await flushPromises();
    serve({ "/api/prs": "hang", "/api/issues": "hang" });
    const again = mount(GithubPane);
    await flushPromises();
    expect(again.text()).toContain("No repositories configured");
  });

  it("waits for both lists before showing anything when only one was ever read", async () => {
    serve({ "/api/prs": prsOf("a pr"), "/api/issues": "fail" });
    mount(GithubPane).unmount();
    await flushPromises();
    serve({ "/api/prs": "hang", "/api/issues": "hang" });
    const again = mount(GithubPane);
    await flushPromises();
    expect(again.find('[data-testid="github-loading"]').exists()).toBe(true);
    expect(again.text()).not.toContain("No repositories configured");
  });

  it("does not say nothing is configured while retrying after reads that failed", async () => {
    serve({ "/api/prs": "fail", "/api/issues": { repos: [] } });
    const pane = mount(GithubPane);
    await flushPromises();
    serve({ "/api/prs": "hang", "/api/issues": "hang" });
    await pane.get('[data-testid="github-refresh"]').trigger("click");
    await flushPromises();
    expect(pane.text()).not.toContain("No repositories configured");
  });

  it("holds an issue's Start until this visit has read where the clones are", async () => {
    const clone = { repos: [{ repo: "octo/a", dirs: [{ path: "/w/a", label: "a", orderPriority: null }], primary: "/w/a" }] };
    serve({ "/api/prs": { repos: [] }, "/api/issues": { repos: [{ repo: "octo/a", issues: [issue(2, "an issue")] }] }, "/api/repo-dirs": clone });
    mount(GithubPane).unmount();
    await flushPromises();
    const held = heldFetch();
    const again = mount(GithubPane);
    await flushPromises();
    const icon = () => again.get('[data-testid="issue-start"] .material-symbols-outlined').text();
    expect(again.get('[data-testid="issue-start"]').attributes("disabled")).toBeDefined();
    expect(icon()).toBe("hourglass_top");
    expect(again.get('[data-testid="issue-start"]').attributes("aria-label")).toBe("Checking where the clones are…");
    held.release("/api/repo-dirs", clone);
    await flushPromises();
    expect(again.get('[data-testid="issue-start"]').attributes("disabled")).toBeUndefined();
    expect(icon()).toBe("play_arrow");
  });
});

describe("IssueStartButton while the clones are read again", () => {
  it("disables an open clone menu's choices when a reload starts reading the clones", async () => {
    const twoClones = {
      repos: [
        {
          repo: "octo/a",
          dirs: [
            { path: "/w/a1", label: "a1", orderPriority: null },
            { path: "/w/a2", label: "a2", orderPriority: null },
          ],
          primary: null,
        },
      ],
    };
    serve({ "/api/prs": { repos: [] }, "/api/issues": { repos: [{ repo: "octo/a", issues: [issue(2, "an issue")] }] }, "/api/repo-dirs": twoClones });
    const pane = mount(GithubPane, { attachTo: document.body });
    await flushPromises();
    await pane.get('[data-testid="issue-start"]').trigger("click");
    expect(pane.findAll('[data-testid="issue-start-clone"]')).toHaveLength(2);
    heldFetch();
    await pane.get('[data-testid="github-refresh"]').trigger("click");
    await flushPromises();
    pane.findAll('[data-testid="issue-start-clone"]').forEach((choice) => expect(choice.attributes("disabled")).toBeDefined());
    pane.unmount();
  });
});

describe("RepoInsightsPicker: what is remembered", () => {
  it("replaces the remembered list with a new answer, and remembers that one", async () => {
    serve({ "/api/github/insights/repos": { repos: [{ repo: "octo/old", syncedAt: null }] } });
    mount(RepoInsightsPicker).unmount();
    await flushPromises();
    serve({ "/api/github/insights/repos": { repos: [{ repo: "octo/new", syncedAt: null }] } });
    const again = mount(RepoInsightsPicker);
    expect(again.text()).toContain("octo/old");
    await flushPromises();
    expect(again.text()).toContain("octo/new");
    expect(again.text()).not.toContain("octo/old");
    again.unmount();
    serve({ "/api/github/insights/repos": "hang" });
    const third = mount(RepoInsightsPicker);
    await flushPromises();
    expect(third.text()).toContain("octo/new");
  });

  it("shows a remembered empty answer as empty while it reads again", async () => {
    serve({ "/api/github/insights/repos": { repos: [] } });
    mount(RepoInsightsPicker).unmount();
    await flushPromises();
    serve({ "/api/github/insights/repos": "hang" });
    const again = mount(RepoInsightsPicker);
    await flushPromises();
    expect(again.text()).toContain("No GitHub repository yet");
  });

  it("says only that it failed when a first read fails, not that there is no repository", async () => {
    serve({ "/api/github/insights/repos": "fail" });
    const picker = mount(RepoInsightsPicker);
    await flushPromises();
    expect(picker.text()).toContain("Could not load the insights.");
    expect(picker.text()).not.toContain("No GitHub repository yet");
  });

  it("does not take a list from a failed answer, even one shaped like a list", async () => {
    serve({ "/api/github/insights/repos": { repos: [{ repo: "octo/hello", syncedAt: null }] } });
    mount(RepoInsightsPicker).unmount();
    await flushPromises();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ repos: [{ repo: "octo/error-page", syncedAt: null }] }), { status: 500 })),
    );
    const again = mount(RepoInsightsPicker);
    await flushPromises();
    expect(again.text()).toContain("Could not load the insights.");
    expect(again.text()).toContain("octo/hello");
    expect(again.text()).not.toContain("octo/error-page");
  });
});
