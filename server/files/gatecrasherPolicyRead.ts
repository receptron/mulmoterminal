// The three gatecrasher documents, as far as they can be understood. Pure: the texts come in, already
// read; the route owns the reading (gatecrasherSiblings.ts).
//
// The policy is the file that was opened, so it is always shown when it parses on its own — a missing
// or broken sibling must not hide the undecided cells. The table and gatecrasher's own checks need all
// three, as its `validate` does.
import { parseDocuments, policySchema, type Documents, type Issue, type Policy } from "gatecrasher/browser";

/** A sibling document as the route found it. */
export type SiblingText = { kind: "text"; text: string } | { kind: "missing" } | { kind: "unreadable" };

export type DocumentProblem = { file: string; kind: "missing" | "unreadable" | "invalid-json" };

export interface PolicyDocInput {
  policy: string;
  model: SiblingText;
  surface: SiblingText;
}

export interface PolicyDocState {
  problems: DocumentProblem[];
  issues: Issue[];
  documents: Documents | undefined;
  policy: Policy | undefined;
}

export const MODEL_FILE = "model.json";
export const SURFACE_FILE = "surface.json";
export const POLICY_FILE = "policy.json";

type Parsed = { ok: true; value: unknown } | { ok: false; problem: DocumentProblem };

const parseJson = (file: string, text: string): Parsed => {
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch {
    return { ok: false, problem: { file, kind: "invalid-json" } };
  }
};

const parseSibling = (file: string, sibling: SiblingText): Parsed =>
  sibling.kind === "text" ? parseJson(file, sibling.text) : { ok: false, problem: { file, kind: sibling.kind } };

const policyAlone = (parsed: Parsed): Policy | undefined => {
  if (!parsed.ok) return undefined;
  const result = policySchema.safeParse(parsed.value);
  return result.success ? result.data : undefined;
};

/** What the preview can say about the documents. */
export function readPolicyDocuments(input: PolicyDocInput): PolicyDocState {
  const policy = parseJson(POLICY_FILE, input.policy);
  const model = parseSibling(MODEL_FILE, input.model);
  const surface = parseSibling(SURFACE_FILE, input.surface);
  const problems = [model, surface, policy].flatMap((parsed) => (parsed.ok ? [] : [parsed.problem]));
  if (!policy.ok || !model.ok || !surface.ok) return { problems, issues: [], documents: undefined, policy: policyAlone(policy) };
  const { documents, issues } = parseDocuments({ model: model.value, surface: surface.value, policy: policy.value });
  return { problems, issues, documents, policy: documents?.policy ?? policyAlone(policy) };
}
