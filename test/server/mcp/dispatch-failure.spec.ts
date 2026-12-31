// @vitest-environment node
import { describe, it, expect, afterEach, vi } from "vitest";
import path from "node:path";
import { MAX_REASON_CHARS, dispatchFailure, refusalReason } from "../../../server/mcp/dispatch-failure.js";
import { buildGuiMcpServer } from "../../../server/mcp/broker.js";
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
  const workspace = path.resolve("/ws");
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

  it("falls back to the status when the answer is not a reason", async () => {
    const message = await refusedWith("presentHtml", 500, "<html>");
    expect(message).toMatch(/responded 500$/);
  });
});
