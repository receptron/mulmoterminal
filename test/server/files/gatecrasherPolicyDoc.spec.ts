// @vitest-environment node
// #3933. The gatecrasher policy Preview as pure functions: the three documents read, then drawn.
import { describe, it, expect } from "vitest";
import { readPolicyDocuments, type SiblingText } from "../../../server/files/gatecrasherPolicyRead";
import { gatecrasherPolicyParts } from "../../../server/files/gatecrasherPolicyDoc";
import { gatecrasherLabelsFor } from "../../../server/files/gatecrasherLabels";

const MODEL = {
  version: 1,
  app: { name: "shop", description: "a shop" },
  roles: [
    { id: "customer", description: "buys", identifiedBy: "session" },
    { id: "admin", description: "runs it", identifiedBy: "claim" },
    { id: "anonymous", description: "not signed in", identifiedBy: "no session" },
  ],
  entities: [
    { id: "order", store: "postgres:orders", owner: "customer_id" },
    { id: "product", store: "postgres:products", owner: "shop" },
  ],
};

const SURFACE = {
  version: 1,
  include: ["src/**"],
  entries: [
    {
      id: "GET /orders/:id",
      kind: "http",
      name: "read an order",
      locations: [{ file: "src/orders.ts" }],
      auth: "session",
      operations: [{ entity: "order", action: "read" }],
    },
    {
      id: "GET /products",
      kind: "http",
      name: "list products",
      locations: [{ file: "src/products.ts" }],
      auth: "none",
      operations: [{ entity: "product", action: "list" }],
    },
  ],
};

const POLICY = {
  version: 1,
  actions: ["read", "list"],
  defaults: [{ role: "anonymous", decision: "deny", rationale: "not signed in" }],
  rules: [
    { role: "customer", entity: "order", action: "read", decision: "conditional", condition: "own orders only" },
    {
      role: "admin",
      entity: "order",
      action: "read",
      decision: "undecided",
      rationale: "support needs it, but nothing checks the claim",
      evidence: [{ file: "src/orders.ts", line: 12, says: "no role check" }],
      recommendation: "allow, behind the admin claim",
      question: "support_access",
    },
    { role: "customer", entity: "product", action: "list", decision: "allow" },
    { role: "admin", entity: "product", action: "list", decision: "allow" },
    { role: "anonymous", entity: "product", action: "list", decision: "allow" },
  ],
};

const text = (value: unknown): SiblingText => ({ kind: "text", text: JSON.stringify(value) });
const EN = gatecrasherLabelsFor("en");
const draw = (policy: unknown, model: SiblingText = text(MODEL), surface: SiblingText = text(SURFACE)) =>
  gatecrasherPolicyParts(readPolicyDocuments({ policy: typeof policy === "string" ? policy : JSON.stringify(policy), model, surface }), EN).html;

describe("readPolicyDocuments", () => {
  it("parses all three and runs gatecrasher's own checks", () => {
    const state = readPolicyDocuments({ policy: JSON.stringify(POLICY), model: text(MODEL), surface: text(SURFACE) });
    expect(state.problems).toEqual([]);
    expect(state.documents?.model.app.name).toBe("shop");
    expect(state.issues.some((issue) => issue.level === "warning")).toBe(true);
    expect(state.issues.some((issue) => issue.level === "error")).toBe(false);
  });

  it("keeps the policy when a sibling is missing or unreadable, and names each", () => {
    const state = readPolicyDocuments({ policy: JSON.stringify(POLICY), model: { kind: "missing" }, surface: { kind: "unreadable" } });
    expect(state.problems).toEqual([
      { file: "model.json", kind: "missing" },
      { file: "surface.json", kind: "unreadable" },
    ]);
    expect(state.documents).toBeUndefined();
    expect(state.policy?.rules).toHaveLength(POLICY.rules.length);
  });

  it("reports a document that is not JSON", () => {
    const state = readPolicyDocuments({ policy: "{", model: text(MODEL), surface: { kind: "text", text: "not json" } });
    expect(state.problems).toEqual([
      { file: "surface.json", kind: "invalid-json" },
      { file: "policy.json", kind: "invalid-json" },
    ]);
    expect(state.policy).toBeUndefined();
  });

  it("carries the schema errors and no documents when a document has the wrong shape", () => {
    const state = readPolicyDocuments({ policy: JSON.stringify({ ...POLICY, version: 2 }), model: text(MODEL), surface: text(SURFACE) });
    expect(state.documents).toBeUndefined();
    expect(state.issues.some((issue) => issue.level === "error" && issue.document === "policy")).toBe(true);
    expect(state.policy).toBeUndefined();
  });
});

describe("gatecrasherPolicyParts", () => {
  it("draws one table per entity, a column per role, and every decision's mark", () => {
    const html = draw(POLICY);
    expect(html).toContain("<h1>Access policy: shop</h1>");
    expect(html).toContain("<tr><th>order</th><th>customer</th><th>admin</th><th>anonymous</th></tr>");
    expect(html).toContain(
      '<tr><td>read</td><td class="mark d-conditional">if</td><td class="mark d-undecided">?</td><td class="mark d-default-deny">deny*</td></tr>',
    );
    expect(html).toContain('<tr><td>list</td><td class="mark d-allow">allow</td><td class="mark d-allow">allow</td><td class="mark d-allow">allow</td></tr>');
    expect(html).toContain('<p class="legend">allow = allowed, deny = denied by a rule, deny* = denied by the role&#39;s default');
  });

  it("lists each undecided cell with its reason, evidence, recommendation and question", () => {
    const html = draw(POLICY);
    expect(html).toContain("<h2>Undecided cells (1)</h2>");
    expect(html).toContain("<strong><code>admin/order/read</code></strong>");
    expect(html).toContain("(support_access)");
    expect(html).toContain("Why it is open: support needs it, but nothing checks the claim");
    expect(html).toContain("<code>src/orders.ts:12</code> no role check");
    expect(html).toContain("Recommended: allow, behind the admin claim");
    expect(html).toContain(EN.settle);
  });

  it("says so when every cell is decided and nothing is wrong", () => {
    const decided = {
      ...POLICY,
      rules: POLICY.rules.map((rule) =>
        rule.decision === "undecided" ? { role: rule.role, entity: rule.entity, action: rule.action, decision: "deny" } : rule,
      ),
    };
    const html = draw(decided);
    expect(html).toContain(EN.noUndecided);
    expect(html).toContain(EN.noIssues);
    expect(html).not.toContain(EN.settle);
  });

  it("shows the undecided cells but no table when a sibling is missing", () => {
    const html = draw(POLICY, { kind: "missing" });
    expect(html).toContain('<h3 class="error">Errors</h3>');
    expect(html).toContain("model.json is not in this folder.");
    expect(html).toContain(EN.incomplete);
    expect(html).not.toContain("<table>");
    expect(html).toContain("admin/order/read");
  });

  it("shows only the problem when the policy itself cannot be read", () => {
    const html = draw("{");
    expect(html).toContain("policy.json is not valid JSON.");
    expect(html).not.toContain(EN.undecided);
  });

  it("escapes every value taken from the documents", () => {
    const hostile = "<img src=x onerror=alert(1)>";
    const model = { ...MODEL, app: { name: hostile, description: "x" } };
    const policy = {
      ...POLICY,
      rules: POLICY.rules.map((rule) => (rule.decision === "undecided" ? { ...rule, rationale: hostile, recommendation: hostile } : rule)),
    };
    const html = draw(policy, text(model));
    expect(html).not.toContain("<img");
    expect(html).toContain("&lt;img src=x onerror=alert(1)&gt;");
  });

  it("speaks the language it is given, and English for one it does not know", () => {
    const state = readPolicyDocuments({ policy: JSON.stringify(POLICY), model: text(MODEL), surface: text(SURFACE) });
    expect(gatecrasherPolicyParts(state, gatecrasherLabelsFor("ja")).html).toContain("<h2>未定のセル (1)</h2>");
    expect(gatecrasherPolicyParts(state, gatecrasherLabelsFor("fr")).html).toContain("<h2>Undecided cells (1)</h2>");
    expect(gatecrasherPolicyParts(state, gatecrasherLabelsFor(false)).html).toContain("<h1>Access policy: shop</h1>");
  });

  it("takes the app's colours when given a theme", () => {
    const state = readPolicyDocuments({ policy: JSON.stringify(POLICY), model: text(MODEL), surface: text(SURFACE) });
    const theme = { bg: "#1a1a2e", fg: "#e6e6f0", muted: "#a0a0b8", subtle: "#232342", border: "#33335a", link: "#4a8cff" };
    expect(gatecrasherPolicyParts(state, EN, theme).style).toContain("background:#1a1a2e");
    expect(gatecrasherPolicyParts(state, EN).style).not.toContain("background:#1a1a2e");
  });
});
