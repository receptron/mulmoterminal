// The gatecrasher policy Preview: the documents' problems, the role x entity x operation table, and
// the cells still undecided. Pure — the state in, HTML out — and, like every rendered document, it
// runs no script and escapes every value taken from the files (renderedDoc.ts).
import {
  buildMatrix,
  cellKey,
  undecidedRules,
  type Documents,
  type EffectiveDecision,
  type Issue,
  type MatrixRow,
  type Policy,
  type Rule,
} from "gatecrasher/browser";
import { escapeHtml, themeStyle, type RenderedParts } from "./renderedDoc.js";
import type { PreviewTheme } from "../../common/previewTheme.js";
import type { GatecrasherLabels } from "./gatecrasherLabels.js";
import type { DocumentProblem, PolicyDocState } from "./gatecrasherPolicyRead.js";

const MARK: Record<EffectiveDecision, string> = {
  allow: "allow",
  deny: "deny",
  "default-deny": "deny*",
  conditional: "if",
  undecided: "?",
  unspecified: "·",
};

// Tints rather than solid colours, so one sheet reads on a light and a dark ground alike.
const STYLE = [
  "body{max-width:none}",
  ".wrap{overflow:auto}",
  "table{font-size:13px;margin-bottom:1rem}td.mark{text-align:center;font-family:ui-monospace,monospace}",
  ".d-allow{background:rgba(46,160,67,.18)}.d-deny{background:rgba(218,54,51,.18)}",
  ".d-default-deny{background:rgba(218,54,51,.08)}.d-conditional{background:rgba(210,153,34,.2)}",
  ".d-undecided{background:rgba(219,109,40,.35);font-weight:bold}.d-unspecified{opacity:.6}",
  ".error{color:#d1242f}.legend,.muted{opacity:.75;font-size:13px}",
].join("");

/** An element around HTML that is already safe; `className` is always one of ours. */
const element = (name: string, inner: string, className = ""): string =>
  className ? `<${name} class="${className}">${inner}</${name}>` : `<${name}>${inner}</${name}>`;
const textElement = (name: string, text: string, className = ""): string => element(name, escapeHtml(text), className);

const listOf = (items: string[]): string => element("ul", items.map((item) => element("li", item)).join(""));

const problemText = (problem: DocumentProblem, labels: GatecrasherLabels): string => {
  if (problem.kind === "missing") return labels.missing(problem.file);
  return problem.kind === "unreadable" ? labels.unreadable(problem.file) : labels.invalidJson(problem.file);
};

const issueText = (issue: Issue): string => escapeHtml([issue.document, issue.path].filter(Boolean).join(" ") + ": " + issue.message);

const issuesSection = (state: PolicyDocState, labels: GatecrasherLabels): string => {
  const problems = state.problems.map((problem) => escapeHtml(problemText(problem, labels)));
  const errors = [...problems, ...state.issues.filter((issue) => issue.level === "error").map(issueText)];
  const warnings = state.issues.filter((issue) => issue.level === "warning").map(issueText);
  const parts = [`<h2>${escapeHtml(labels.problems)}</h2>`];
  if (errors.length) parts.push(`<h3 class="error">${escapeHtml(labels.errors)}</h3>`, listOf(errors));
  if (warnings.length) parts.push(`<h3>${escapeHtml(labels.warnings)}</h3>`, listOf(warnings));
  if (!errors.length && !warnings.length) parts.push(`<p>${escapeHtml(labels.noIssues)}</p>`);
  return parts.join("");
};

const markCell = (decision: EffectiveDecision): string => `<td class="mark d-${decision}">${escapeHtml(MARK[decision])}</td>`;

const entityTable = (entity: string, rows: MatrixRow[], roles: string[]): string => {
  const head = element("tr", [entity, ...roles].map((name) => textElement("th", name)).join(""));
  const body = rows.map((row) => element("tr", textElement("td", row.action) + roles.map((role) => markCell(row.decisions[role] ?? "unspecified")).join("")));
  return element("div", element("table", element("thead", head) + element("tbody", body.join(""))), "wrap");
};

const matrixTables = (documents: Documents): string => {
  const rows = buildMatrix(documents.model, documents.policy, documents.surface);
  const roles = documents.model.roles.map((role) => role.id);
  const entities = [...new Set(rows.map((row) => row.entity))];
  return entities
    .map((entity) =>
      entityTable(
        entity,
        rows.filter((row) => row.entity === entity),
        roles,
      ),
    )
    .join("");
};

const matrixSection = (documents: Documents | undefined, labels: GatecrasherLabels): string => {
  const heading = `<h2>${escapeHtml(labels.matrix)}</h2>`;
  if (!documents) return `${heading}<p class="muted">${escapeHtml(labels.incomplete)}</p>`;
  return `${heading}${matrixTables(documents)}<p class="legend">${escapeHtml(labels.legend)}</p>`;
};

const evidenceItem = (evidence: Rule["evidence"][number]): string => {
  const place = evidence.line === undefined ? evidence.file : `${evidence.file}:${evidence.line}`;
  return `<code>${escapeHtml(place)}</code> ${escapeHtml(evidence.says)}`;
};

const undecidedItem = (rule: Rule, labels: GatecrasherLabels): string => {
  const details = [
    ...(rule.rationale ? [`${escapeHtml(labels.whyOpen)}: ${escapeHtml(rule.rationale)}`] : []),
    ...rule.evidence.map(evidenceItem),
    ...(rule.recommendation ? [`${escapeHtml(labels.recommended)}: ${escapeHtml(rule.recommendation)}`] : []),
  ];
  const question = rule.question ? ` <span class="muted">(${escapeHtml(rule.question)})</span>` : "";
  return `<strong><code>${escapeHtml(cellKey(rule))}</code></strong>${question}${details.length ? listOf(details) : ""}`;
};

const undecidedSection = (policy: Policy | undefined, labels: GatecrasherLabels): string => {
  if (!policy) return "";
  const open = undecidedRules(policy);
  const heading = `<h2>${escapeHtml(labels.undecided)} (${open.length})</h2>`;
  if (!open.length) return `${heading}<p>${escapeHtml(labels.noUndecided)}</p>`;
  return `${heading}${listOf(open.map((rule) => undecidedItem(rule, labels)))}<p class="muted">${escapeHtml(labels.settle)}</p>`;
};

const titleOf = (state: PolicyDocState, labels: GatecrasherLabels): string => {
  const app = state.documents?.model.app.name;
  return textElement("h1", app ? [labels.title, app].join(": ") : labels.title);
};

/** The whole Preview and its style; with a theme, in the app's colours as the other Previews are. */
export function gatecrasherPolicyParts(state: PolicyDocState, labels: GatecrasherLabels, theme: PreviewTheme | null = null): RenderedParts {
  const html = [titleOf(state, labels), issuesSection(state, labels), matrixSection(state.documents, labels), undecidedSection(state.policy, labels)].join("");
  return { html, style: theme ? `${STYLE}${themeStyle(theme)}` : STYLE };
}
