// @vitest-environment node
// `mulmoterminal app` (#3741): what its arguments ask for, and what it prints and exits with.
import { describe, it, expect } from "vitest";
import { callOutcome, describeLines, listLines, parseAppArgs, parseArgumentsJson, portFrom } from "../../bin/app-command.js";
import { runAppCommand, type AppEffects } from "../../bin/app.js";

const SESSION = "0da31c26-6acd-4492-9e04-cb4ec4ea294a";
const CELL_ENV = { MULMOTERMINAL_SESSION_ID: SESSION, MULMOTERMINAL_PORT: "40001" };

describe("parseAppArgs", () => {
  it("asks for help with nothing, --help or -h", () => {
    for (const args of [[], ["--help"], ["retouchPhoto", "-h"]]) expect(parseAppArgs(args, CELL_ENV)).toEqual({ help: true });
  });

  it("lists, on the cell's port", () => {
    expect(parseAppArgs(["list"], CELL_ENV)).toEqual({ action: "list", port: 40001 });
    expect(parseAppArgs(["list", "x"], CELL_ENV)).toHaveProperty("error");
  });

  it("describes one app, refusing a missing name, extra words and --session", () => {
    expect(parseAppArgs(["describe", "retouchPhoto"], {})).toEqual({ action: "describe", port: 34567, toolName: "retouchPhoto" });
    for (const args of [["describe"], ["describe", "-"], ["describe", "a", "b"], ["describe", "a", "--session", SESSION]]) {
      expect(parseAppArgs(args, CELL_ENV)).toHaveProperty("error");
    }
  });

  it("calls an app named list, describe or call through the explicit call form", () => {
    for (const toolName of ["list", "describe", "call", "retouchPhoto"]) {
      expect(parseAppArgs(["call", toolName, '{"a":1}'], CELL_ENV)).toEqual({ action: "call", port: 40001, sessionId: SESSION, toolName, json: '{"a":1}' });
    }
    expect(parseAppArgs(["call"], CELL_ENV)).toHaveProperty("error");
  });

  it("calls a tool for the cell's session, with {} when no arguments are given", () => {
    expect(parseAppArgs(["retouchPhoto"], CELL_ENV)).toEqual({ action: "call", port: 40001, sessionId: SESSION, toolName: "retouchPhoto", json: "{}" });
    expect(parseAppArgs(["retouchPhoto", '{"a":1}'], CELL_ENV)).toMatchObject({ json: '{"a":1}' });
    expect(parseAppArgs(["retouchPhoto", "-"], CELL_ENV)).toMatchObject({ json: "-" });
  });

  it("takes --session and --port over the cell's own, wherever they sit", () => {
    const other = "11111111-2222-3333-4444-555555555555";
    expect(parseAppArgs(["--session", other, "retouchPhoto", "--port", "5"], CELL_ENV)).toMatchObject({ sessionId: other, port: 5 });
  });

  it("refuses a session that is not a session id before anything is sent", () => {
    for (const bad of ["s2", "mt-0da31c26-6acd-4492-9e04-cb4ec4ea294a", "0da31c26"]) {
      expect(parseAppArgs(["retouchPhoto", "--session", bad], CELL_ENV), bad).toHaveProperty("error");
    }
    expect(parseAppArgs(["retouchPhoto"], { MULMOTERMINAL_SESSION_ID: "nope" })).toHaveProperty("error");
  });

  it("refuses a call with no session to show it in, saying how to give one", () => {
    const parsed = parseAppArgs(["retouchPhoto"], {});
    expect(parsed).toHaveProperty("error");
    expect(JSON.stringify(parsed)).toContain("--session");
  });

  it("refuses a missing app name and an unknown option, before anything is sent", () => {
    for (const args of [["--port", "5"], ["--unknown"], ["retouchPhoto", "--unknown"], ["-"], ["--session", "s", "-"]]) {
      expect(parseAppArgs(args, CELL_ENV), JSON.stringify(args)).toHaveProperty("error");
    }
  });

  it("refuses --session on list, which names every app whatever the session", () => {
    expect(parseAppArgs(["list", "--session", "s2"], CELL_ENV)).toHaveProperty("error");
  });

  it("refuses a flag without its value, and JSON split over several words", () => {
    expect(parseAppArgs(["retouchPhoto", "--session"], CELL_ENV)).toHaveProperty("error");
    expect(parseAppArgs(["retouchPhoto", "--port", "--session", "x"], CELL_ENV)).toHaveProperty("error");
    expect(parseAppArgs(["retouchPhoto", "{", "}"], CELL_ENV)).toHaveProperty("error");
  });
});

describe("portFrom", () => {
  it("prefers --port, then MULMOTERMINAL_PORT, then PORT, then the default", () => {
    expect(portFrom("7", { MULMOTERMINAL_PORT: "8", PORT: "9" })).toMatchObject({ port: 7 });
    expect(portFrom(undefined, { MULMOTERMINAL_PORT: "8", PORT: "9" })).toMatchObject({ port: 8 });
    expect(portFrom(undefined, { PORT: "9" })).toMatchObject({ port: 9 });
    expect(portFrom(undefined, {})).toEqual({ port: 34567 });
  });

  it("refuses a named port that is not 1..65535, naming where it came from, instead of using the default", () => {
    for (const raw of ["abc", "-3", "0", "70000", "80x", "8.5", ""]) expect(portFrom(raw, {}), raw).toHaveProperty("error");
    expect(JSON.stringify(portFrom(undefined, { MULMOTERMINAL_PORT: "0" }))).toContain("MULMOTERMINAL_PORT");
    expect(parseAppArgs(["retouchPhoto", "--port", "70000"], CELL_ENV)).toHaveProperty("error");
  });
});

describe("parseArgumentsJson", () => {
  it("accepts an object and refuses anything else, saying why", () => {
    expect(parseArgumentsJson('{"imagePath":"~/a.jpg"}')).toEqual({ value: { imagePath: "~/a.jpg" } });
    for (const text of ["[]", "1", "null", '"x"', "{nope"]) expect(parseArgumentsJson(text)).toHaveProperty("error");
  });
});

describe("listLines / callOutcome", () => {
  it("names each app with its group and the first sentence of its description, leaving out tools in no group", () => {
    const body = {
      tools: [
        { toolName: "retouchPhoto", group: "render", description: "Show a photo. More." },
        { toolName: "x", group: "data" },
        { toolName: "spawnBackgroundChat" },
        { nope: 1 },
      ],
    };
    expect(listLines(body)).toEqual(["retouchPhoto  (render)  — Show a photo", "x  (data)"]);
    expect(listLines({})).toEqual(["No apps are offered."]);
  });

  it("describes an app as its heading, description and argument schema", () => {
    const lines = describeLines({ name: "retouchPhoto", group: "render", description: "Retouch.", parameters: { type: "object" } });
    expect(lines.slice(0, 3)).toEqual(["retouchPhoto  (render)", "", "Retouch."]);
    expect(JSON.parse(lines.slice(5).join("\n"))).toEqual({ type: "object" });
    expect(describeLines(null)).toEqual(["The server did not describe the app."]);
  });

  it("prints the text and exits 0, or 1 when the app refused", () => {
    expect(callOutcome({ content: [{ type: "text", text: "shown" }] })).toEqual({ text: "shown", exitCode: 0 });
    expect(callOutcome({ content: [{ type: "text", text: "not allowed" }], isError: true })).toEqual({ text: "not allowed", exitCode: 1 });
    expect(callOutcome({ isError: true })).toEqual({ text: "the app refused the call", exitCode: 1 });
  });
});

describe("runAppCommand", () => {
  const effects = (answer: unknown, stdin = "") => {
    const out: string[] = [];
    const err: string[] = [];
    const sent: { url: string; init: RequestInit | undefined }[] = [];
    const fx: AppEffects = {
      env: CELL_ENV,
      readStdin: () => Promise.resolve(stdin),
      requestJson: (url, init) => (sent.push({ url, init }), Promise.resolve(answer)),
      out: (line) => out.push(line),
      err: (line) => err.push(line),
    };
    return { fx, out, err, sent };
  };

  it("posts the call for the cell and prints the answer", async () => {
    const { fx, out, sent } = effects({ content: [{ type: "text", text: "shown" }] });
    expect(await runAppCommand(["retouchPhoto", '{"imagePath":"~/a.jpg"}'], fx)).toBe(0);
    expect(sent[0]?.url).toBe("http://127.0.0.1:40001/api/apps/call");
    expect(JSON.parse(String(sent[0]?.init?.body))).toEqual({ sessionId: SESSION, toolName: "retouchPhoto", arguments: { imagePath: "~/a.jpg" } });
    expect(out).toEqual(["shown"]);
  });

  it("asks the server for one app's description, escaping the name", async () => {
    const { fx, out, sent } = effects({ name: "presentChart", description: "Chart.", parameters: {} });
    expect(await runAppCommand(["describe", "presentChart"], fx)).toBe(0);
    expect(sent[0]?.url).toBe("http://127.0.0.1:40001/api/apps/presentChart");
    expect(sent[0]?.init).toBeUndefined();
    expect(out[0]).toBe("presentChart");
  });

  it("reads the arguments from standard input for -", async () => {
    const { fx, sent } = effects({ content: [] }, '{"a":2}');
    await runAppCommand(["presentChart", "-"], fx);
    expect(JSON.parse(String(sent[0]?.init?.body)).arguments).toEqual({ a: 2 });
  });

  it("exits 2 on bad arguments without calling anything, and 1 when the server fails", async () => {
    const bad = effects({});
    expect(await runAppCommand(["presentChart", "{nope"], bad.fx)).toBe(2);
    expect(bad.sent).toHaveLength(0);
    const failing = effects({});
    failing.fx.requestJson = () => Promise.reject(new Error("MulmoTerminal is not answering"));
    expect(await runAppCommand(["list"], failing.fx)).toBe(1);
    expect(failing.err).toEqual(["MulmoTerminal is not answering"]);
  });
});
