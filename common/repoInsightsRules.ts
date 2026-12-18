// How the insights view classifies an issue or PR (#4124). Pure; the rules were chosen from what the
// repos actually carry: labels are rare (2 of 2702 PRs here) while a conventional title prefix is
// near-universal, so the prefix decides and a label adds to it.
import { CHANGE_REASONS, type ChangeReason, type CiClass, type InsightsIssue, type InsightsPr, type Severity } from "./repoInsights.js";

const TYPE_WORD = /^[a-z]+$/i;

const REASONS: ReadonlySet<string> = new Set(CHANGE_REASONS);

const isReason = (word: string): word is ChangeReason => REASONS.has(word);

/** The conventional-commit type a title starts with, lowercased, or null. */
export function titlePrefix(title: string): string | null {
  const trimmed = title.trimStart();
  const colon = trimmed.indexOf(":");
  if (colon < 0) return null;
  const head = trimmed.slice(0, colon);
  const bare = head.endsWith("!") ? head.slice(0, -1) : head;
  const type = bare.endsWith(")") ? typeBeforeScope(bare) : bare;
  return TYPE_WORD.test(type) ? type.toLowerCase() : null;
}

/** `type(scope)` read as `type`, or "" when the parentheses are not one scope. */
function typeBeforeScope(head: string): string {
  const open = head.indexOf("(");
  const scope = open < 0 ? "" : head.slice(open + 1, -1);
  return open < 0 || scope.includes("(") || scope.includes(")") ? "" : head.slice(0, open);
}

/** Why a change was made, from its title prefix. Anything unrecognised is `other`. */
export function changeReason(title: string): ChangeReason {
  const prefix = titlePrefix(title);
  return prefix !== null && prefix !== "other" && isReason(prefix) ? prefix : "other";
}

export const BUG_LABEL = "bug";
export const REGRESSION_LABEL = "regression";
const BUG_ISSUE_PREFIXES: ReadonlySet<string> = new Set(["fix", "bug"]);
const SEVERITY_LABELS: readonly Severity[] = ["major", "normal", "minor"];

const hasLabel = (labels: readonly string[], wanted: string): boolean => labels.some((label) => label.toLowerCase() === wanted);

export function isBugIssue(issue: Pick<InsightsIssue, "title" | "labels">): boolean {
  const prefix = titlePrefix(issue.title);
  return hasLabel(issue.labels, BUG_LABEL) || (prefix !== null && BUG_ISSUE_PREFIXES.has(prefix));
}

export const isBugFixPr = (pr: Pick<InsightsPr, "title">): boolean => titlePrefix(pr.title) === "fix";

/** The most severe severity label present, else `unclassified`. */
export function severityOf(labels: readonly string[]): Severity {
  return SEVERITY_LABELS.find((severity) => hasLabel(labels, severity)) ?? "unclassified";
}

// Matched against a body when the item is fetched; only the boolean is stored. Words, not
// substrings, for the English: "regress" alone would also catch "regression test".
const REGRESSION_WORDS = /\bregression\b(?!\s+tests?\b)|\bregressed\b|デグレ|\bbroke in\b|\bbroken (?:by|since)\b|\bintroduced (?:by|in) #\d+/i;

export const mentionsRegression = (body: string): boolean => REGRESSION_WORDS.test(body);

/** A regression: labelled one, or a bug whose own text says it is one (the estimate). */
export function isRegressionIssue(issue: Pick<InsightsIssue, "title" | "labels" | "mentionsRegression">): boolean {
  return hasLabel(issue.labels, REGRESSION_LABEL) || (isBugIssue(issue) && issue.mentionsRegression);
}

export function isRegressionPr(pr: Pick<InsightsPr, "title" | "labels" | "mentionsRegression">): boolean {
  return hasLabel(pr.labels, REGRESSION_LABEL) || (isBugFixPr(pr) && pr.mentionsRegression);
}

/** The line a workflow run is counted on. A push elsewhere (a feature branch, a probe) and every
 *  other trigger (a schedule, a manual run, a bot's pull_request_target) is on neither line. */
export function ciClassOf(event: string, onDefaultBranch: boolean): CiClass {
  if (event === "pull_request") return "pullRequest";
  return event === "push" && onDefaultBranch ? "defaultPush" : "other";
}

const CI_FAILURES: ReadonlySet<string> = new Set(["failure", "timed_out", "startup_failure"]);

/** Whether a conclusion is a success, a failure, or neither (cancelled, skipped, neutral, still
 *  running …), which leaves the run out of the rate. */
export function ciOutcomeOf(conclusion: string): "success" | "failure" | null {
  if (conclusion === "success") return "success";
  return CI_FAILURES.has(conclusion) ? "failure" : null;
}
