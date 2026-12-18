// Coming back to a GitHub screen shows what the page last read at once, and reads again behind it.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { ref } from "vue";
import { mount, flushPromises } from "@vue/test-utils";

vi.mock("../../../src/composables/useGithubView", () => ({
  useGithubView: () => ({ isOpen: ref(true), close: vi.fn() }),
}));

const GithubPane = (await import("../../../src/components/GithubPane.vue")).default;
const GithubBoard = (await import("../../../src/components/GithubBoard.vue")).default;
const RepoInsightsPicker = (await import("../../../src/components/RepoInsightsPicker.vue")).default;
const { useBoardOpenWorkOnly } = await import("../../../src/composables/useBoardOpenWorkOnly");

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

  it("replaces them with the new answer", async () => {
    serve(lists);
    mount(GithubPane).unmount();
    await flushPromises();
    serve({ "/api/prs": { repos: [{ repo: "octo/a", prs: [pr(3, "newer pr")] }] }, "/api/issues": lists["/api/issues"] });
    const again = mount(GithubPane);
    await flushPromises();
    expect(again.text()).toContain("newer pr");
    expect(again.text()).not.toContain("first pr");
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

describe("GithubBoard", () => {
  beforeEach(() => useBoardOpenWorkOnly().setBoardOpenWorkOnly(false));

  it("shows the last board at once on a second visit", async () => {
    const board = {
      repos: [
        { repo: "o/r", cards: [{ key: "i-4", column: "todo", issue: { number: 4, title: "make it work", url: "u" }, pr: null, branch: null, cells: [] }] },
      ],
    };
    serve({ "/api/github/board": board });
    mount(GithubBoard).unmount();
    await flushPromises();
    serve({ "/api/github/board": "hang" });
    const again = mount(GithubBoard);
    await flushPromises();
    expect(again.find('[data-testid="github-loading"]').exists()).toBe(false);
    expect(again.text()).toContain("make it work");
    again.unmount();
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
