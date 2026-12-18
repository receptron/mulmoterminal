// Navigation seam for the development insights (#4124): /github/insights lists the repos, and
// /github/insights/:owner/:repo is one repository's dashboard.
import { computed, type ComputedRef } from "vue";
import { router } from "../router";
import { overlayOriginState, overlayReturnPath } from "./overlayOrigin";

const INSIGHTS_ROUTES: ReadonlySet<string> = new Set(["githubInsights", "githubInsightsRepo"]);

const routeName = (): string => {
  const name = router.currentRoute.value.name;
  return typeof name === "string" ? name : "";
};

const param = (value: unknown): string => (typeof value === "string" ? value : "");

/** Open the repo list, keeping where the user came from so closing returns there. */
export function repoInsightsGoto(): void {
  void router.push({ name: "githubInsights", state: overlayOriginState() });
}

export function repoInsightsGotoRepo(repo: string): void {
  const [owner = "", name = ""] = repo.split("/");
  void router.push({ name: "githubInsightsRepo", params: { owner, repo: name }, state: overlayOriginState() });
}

export function useRepoInsightsView(): { isOpen: ComputedRef<boolean>; repo: ComputedRef<string | null>; close: () => void; back: () => void } {
  const repo = computed(() => {
    if (routeName() !== "githubInsightsRepo") return null;
    const { owner, repo: name } = router.currentRoute.value.params;
    return `${param(owner)}/${param(name)}`;
  });
  return {
    isOpen: computed(() => INSIGHTS_ROUTES.has(routeName())),
    repo,
    close: () => void router.push(overlayReturnPath()),
    back: repoInsightsGoto,
  };
}
