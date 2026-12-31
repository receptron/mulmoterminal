// @vitest-environment node
import { describe, it, expect, afterEach, vi } from "vitest";
import path from "node:path";
import { MAX_REASON_CHARS, MAX_TOLD_CHARS, dispatchFailure, refusalReason } from "../../../server/mcp/dispatch-failure.js";
import { buildGuiMcpServer } from "../../../server/mcp/broker.js";
import { SUBMIT_TRANSLATION_TOOL_NAME } from "../../../server/mcp/tool-gate.js";
import { initArtifactsBackend } from "../../../server/backends/plugins/artifacts.js";
import type { GuiCallRecorder } from "../../../server/mcp/gui-call-history.js";
import { callTool, stubFetch } from "../../helpers/guiMcpClient.js";

describe("refusalReason", () => {
  it("is the error the route sent", () => {
    expect(refusalReason({ error: " no such file\n" })).toBe("no such file");
  });

  it.each([[null], [undefined], ["text"], [["error"]], [{}], [{ error: "" }], [{ error: "  " }], [{ error: { message: "x" } }], [{ message: "x" }]])(
    "is null for %j",
    (body) => {
      expect(refusalReason(body)).toBeNull();
    },
  );

  it("keeps a reason of the longest length whole, and cuts a longer one", () => {
    const longest = "x".repeat(MAX_REASON_CHARS);
    expect(refusalReason({ error: longest })).toBe(longest);
    const cut = refusalReason({ error: `${longest}y` });
    expect(cut).toHaveLength(MAX_REASON_CHARS);
    expect(cut).toMatch(/^x+\n… \(truncated\)$/);
    const astral = "\u{1F600}".repeat(MAX_REASON_CHARS);
    expect(refusalReason({ error: astral })).toBe(astral);
    expect(refusalReason({ error: `${astral}y` })).toMatch(/^\u{1F600}+\n… \(truncated\)$/u);
  });
});

describe("dispatchFailure", () => {
  it("names the status, and the reason when there is one", () => {
    expect(dispatchFailure("https://h/x", 500, null)).toBe("https://h/x responded 500");
    expect(dispatchFailure("https://h/x", 400, "why")).toBe("https://h/x responded 400: why");
  });
});

describe("a refused tool call, as the agent receives it", () => {
  const SESSION = "11111111-1111-4111-8111-111111111111";
  // Long enough that writing it into a reason full of artifact paths outgrows the limit.
  const workspace = path.resolve("/ws", "a-folder-of-the-user", "a-project-in-it");
  afterEach(() => vi.unstubAllGlobals());

  const refusedWith = async (tool: string, status: number, body: unknown, history: GuiCallRecorder | null = null): Promise<string> => {
    initArtifactsBackend({ workspace });
    vi.stubGlobal(
      "fetch",
      stubFetch(() => ({ status, body })),
    );
    return callTool(buildGuiMcpServer(SESSION, "http://127.0.0.1:1", { history }), tool, {}).then(
      () => "accepted",
      (error: unknown) => String(error),
    );
  };

  it("carries the plugin's reason, and the call history keeps it", async () => {
    const outputs: unknown[] = [];
    const history: GuiCallRecorder = { start: () => {}, end: (call) => void outputs.push(call.toolOutput) };
    expect(await refusedWith("presentHtml", 400, { error: "html is required" }, history)).toContain("responded 400: html is required");
    expect(outputs).toEqual([expect.stringContaining("html is required")]);
  });

  it("says where an artifact it names is, as a successful reply does", async () => {
    const where = path.join(workspace, "artifacts");
    expect(await refusedWith("presentChart", 400, { error: "cannot read artifacts/a.json" })).toContain(`cannot read ${path.join(where, "a.json")}`);
    expect(await refusedWith("presentSpreadsheet", 400, { error: 'data.import "artifacts/in/none.csv" does not exist' })).toContain(
      `\`artifacts/\` is \`${where}${path.sep}\``,
    );
  });

  it("stays short when the paths it names are written out, and keeps the line about artifacts/", async () => {
    const error = "artifacts/a ".repeat(MAX_REASON_CHARS);
    const chart = await refusedWith("presentChart", 400, { error });
    expect(chart.slice(chart.indexOf("400: ") + "400: ".length).length).toBeLessThanOrEqual(MAX_TOLD_CHARS);
    expect(chart).toMatch(/\(truncated\)$/);
    expect(await refusedWith("presentSpreadsheet", 400, { error })).toContain(`\`artifacts/\` is \`${path.join(workspace, "artifacts")}`);
  });

  const page = (): Response => new Response("<!DOCTYPE html><p>Bad Gateway", { status: 502 });
  const brokenOff = (): Response => {
    const chunks = [new TextEncoder().encode('{"error":"half')];
    const body = new ReadableStream<Uint8Array>({
      pull: (controller) => {
        const chunk = chunks.shift();
        if (chunk) controller.enqueue(chunk);
        else controller.error(new Error("connection lost"));
      },
    });
    return new Response(body, { status: 502 });
  };
  it.each([
    ["is a page", page],
    ["breaks off", brokenOff],
  ])("falls back to the status when the answer %s", async (_label, answer) => {
    const ends: unknown[] = [];
    const history: GuiCallRecorder = { start: () => {}, end: (call) => void ends.push([call.status, call.toolOutput]) };
    vi.stubGlobal("fetch", async () => answer());
    const failure = await callTool(buildGuiMcpServer(SESSION, "http://127.0.0.1:1", { history }), "presentHtml", {}).catch(String);
    expect(failure).toMatch(/responded 502$/);
    expect(ends).toEqual([["failed", expect.stringMatching(/responded 502$/)]]);
  });

  // The broker's own two posts are no refusal of the agent's call: their status is told alone.
  it.each([
    ["the result cannot be shown", "presentHtml", "/api/agent/toolResult", {}, [["failed", expect.stringMatching(/responded 500$/)]]],
    ["a translation cannot be handed in", SUBMIT_TRANSLATION_TOOL_NAME, "/api/translation/submit", { submitTranslationTool: true }, []],
  ])("tells the status alone when %s", async (_label, tool, failing, opts, ended) => {
    const ends: unknown[] = [];
    const history: GuiCallRecorder = { start: () => {}, end: (call) => void ends.push([call.status, call.toolOutput]) };
    vi.stubGlobal("fetch", async (url: unknown) =>
      String(url).endsWith(failing) ? Response.json({ error: "inner detail" }, { status: 500 }) : Response.json({ message: "ok", data: { html: "<p/>" } }),
    );
    const failure = await callTool(buildGuiMcpServer(SESSION, "http://127.0.0.1:1", { history, ...opts }), tool, {}).catch(String);
    expect(failure).toMatch(new RegExp(`${failing} responded 500$`));
    expect(ends).toEqual(ended);
  });
});
