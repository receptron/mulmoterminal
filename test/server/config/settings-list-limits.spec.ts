// @vitest-environment node
// #4273. What the Settings form lets through is what the server stores: every entry a `canAdd…` rule
// accepts, at and around each limit, comes out of the server's sanitizer as it went in, and every
// entry refused for a limit is one the sanitizer would have cut or dropped.
import { describe, it, expect } from "vitest";
import {
  canAddGitlabHost,
  canAddLauncher,
  canAddMcpServer,
  canAddQuickCommand,
  gitlabHostLimit,
  launcherLimit,
  mcpServerLimit,
  quickCommandLimit,
} from "../../../src/components/settingsValidators";
import { sanitizeLaunchers, sanitizeQuickCommands, sanitizeUserMcpServers } from "../../../server/config/app-config";
import { sanitizeGitlabHosts } from "../../../common/gitlabHosts";

const COUNTS = [0, 1, 18, 19, 20, 21];
const LENGTHS = [1, 23, 24, 25, 39, 40, 41, 499, 500, 501];
const listOf = <T>(count: number, entry: (i: number) => T): T[] => Array.from({ length: count }, (_, i) => entry(i));

function expectAgreement(allowed: boolean, limited: boolean, sent: unknown[], stored: unknown[]) {
  expect(allowed).toBe(!limited);
  if (allowed) expect(stored).toEqual(sent);
  else expect(stored).not.toEqual(sent);
}

const LABELLED = COUNTS.flatMap((count) => LENGTHS.flatMap((label) => LENGTHS.map((body) => ({ count, label: "x".repeat(label), body: "y".repeat(body) }))));

describe("the Settings form and the server agree on what a list holds", () => {
  it("launchers", () => {
    LABELLED.forEach(({ count, label, body }) => {
      const existing = listOf(count, (i) => ({ label: `L${i}`, command: `c${i}` }));
      const sent = [...existing, { label, command: body }];
      expectAgreement(canAddLauncher(label, body, existing), launcherLimit(label, body, existing) !== null, sent, sanitizeLaunchers(sent));
    });
  });

  it("phone quick commands", () => {
    LABELLED.forEach(({ count, label, body }) => {
      const existing = listOf(count, (i) => ({ label: `Q${i}`, text: `t${i}` }));
      const sent = [...existing, { label, text: body }];
      expectAgreement(canAddQuickCommand(label, body, existing), quickCommandLimit(label, body, existing) !== null, sent, sanitizeQuickCommands(sent));
    });
  });

  // A character outside the basic plane counts as two, as it does for the server's cut.
  it("measures a length as the server does", () => {
    const sent = [{ label: `${"x".repeat(39)}𠮷`, command: "c" }];
    expectAgreement(canAddLauncher(sent[0].label, "c", []), launcherLimit(sent[0].label, "c", []) !== null, sent, sanitizeLaunchers(sent));
  });

  it.each(COUNTS)("MCP servers, with %i there", (count) => {
    const existing = listOf(count, (i) => ({ id: `m${i}`, url: `http://localhost:${3000 + i}` }));
    const added = { id: "mine", url: "http://localhost:4000/mcp" };
    const sent = [...existing, added];
    expectAgreement(canAddMcpServer(added.id, added.url, existing), mcpServerLimit(existing) !== null, sent, sanitizeUserMcpServers(sent));
  });

  it.each(COUNTS)("GitLab hosts, with %i there", (count) => {
    const existing = listOf(count, (i) => `gitlab${i}.example.com`);
    const sent = [...existing, "gitlab.mine.example.com"];
    expectAgreement(canAddGitlabHost("gitlab.mine.example.com", existing), gitlabHostLimit(existing) !== null, sent, sanitizeGitlabHosts(sent));
  });
});
