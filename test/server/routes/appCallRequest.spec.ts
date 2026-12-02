// @vitest-environment node
import { describe, it, expect } from "vitest";
import { appCallRequest } from "../../../server/routes/appCallRequest.js";
import { appCallRefusal } from "../../../common/appCallRefusal.js";
import { NEVER_AUTO_APPROVED_TOOLS, TOOL_GROUPS } from "../../../common/toolGroups.js";

const isSession = (id: string) => id === "s1";

describe("appCallRequest", () => {
  it("reads the session, the app and its arguments, {} when none are given", () => {
    expect(appCallRequest({ sessionId: "s1", toolName: "retouchPhoto" }, isSession)).toEqual({
      ok: true,
      value: { sessionId: "s1", toolName: "retouchPhoto", args: {} },
    });
    expect(appCallRequest({ sessionId: "s1", toolName: "x_1", arguments: { a: 1 } }, isSession)).toMatchObject({ ok: true, value: { args: { a: 1 } } });
    expect(appCallRequest({ sessionId: "s1", toolName: "a", arguments: null }, isSession)).toMatchObject({ ok: true, value: { args: {} } });
  });

  it.each([
    null,
    [],
    "x",
    { toolName: "a" },
    { sessionId: "s2", toolName: "a" },
    { sessionId: "s1", toolName: "" },
    { sessionId: "s1", toolName: "1a" },
    { sessionId: "s1", toolName: "a".repeat(65) },
    { sessionId: "s1", toolName: "a", arguments: "x" },
  ])("refuses %j", (body) => {
    expect(appCallRequest(body, isSession).ok).toBe(false);
  });
});

describe("appCallRefusal", () => {
  it("allows a tool in any group", () => {
    for (const group of TOOL_GROUPS) expect(appCallRefusal("retouchPhoto", group)).toBeNull();
  });

  it("refuses a tool in no group, naming it", () => {
    expect(appCallRefusal("spawnBackgroundChat", null)).toContain("spawnBackgroundChat");
  });

  it("refuses every tool that must keep its permission prompt, whatever its group", () => {
    for (const name of NEVER_AUTO_APPROVED_TOOLS) expect(appCallRefusal(name, "data")).toContain(name);
  });
});
