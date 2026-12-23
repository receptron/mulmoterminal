// #4260. Why a config save failed, and how long the explanation stays.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { configSaveFailure, configSaveMark, forgetConfigSaveFailure, reasonOfRefusal, reasonOfThrow } from "../../../src/composables/configSaveFailure";
import { postConfigField } from "../../../src/composables/postConfigField";
import { promoteToolbarPin } from "../../../src/composables/toolbarPins";
import { useAppConfig } from "../../../src/composables/useAppConfig";
import { requestTimeoutError } from "../../../src/utils/requestTimeout";
import { CONFIG_SAVE_REFUSALS } from "../../../common/configSaveRefusal";

const answers: (() => Promise<Response>)[] = [];
const json = (status: number, body: unknown) => async () => new Response(JSON.stringify(body), { status });
const throws = (err: unknown) => async () => {
  throw err;
};
const busy = json(503, { error: "x", code: "busy" });

beforeEach(() => {
  forgetConfigSaveFailure();
  answers.length = 0;
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => (answers.shift() ?? json(200, {}))()),
  );
});
afterEach(() => vi.unstubAllGlobals());

const reason = () => configSaveFailure.value?.reason ?? null;

describe("reasonOfRefusal", () => {
  it.each(CONFIG_SAVE_REFUSALS)("takes the server's word %s", (code) => {
    expect(reasonOfRefusal(500, { error: "x", code })).toEqual({ kind: code, backup: null });
    expect(reasonOfRefusal(409, { code, backup: "config.json.bak" })).toEqual({ kind: code, backup: "config.json.bak" });
  });

  it.each([
    [{ error: "prRepos must be an array" }, "prRepos must be an array"],
    [{ error: "x", code: "toString" }, "x"],
    [{ error: "", code: 3 }, "HTTP 400"],
    [{ error: { a: 1 } }, "HTTP 400"],
    [null, "HTTP 400"],
    ["text", "HTTP 400"],
    [[], "HTTP 400"],
  ])("passes on what else it said: %j", (body, detail) => {
    expect(reasonOfRefusal(400, body)).toEqual({ kind: "other", detail });
  });
});

describe("reasonOfThrow", () => {
  it("does not claim the setting was not saved when no answer came", () => {
    expect(reasonOfThrow(requestTimeoutError(8000), false)).toEqual({ kind: "noAnswer" });
    expect(reasonOfThrow(new SyntaxError("Unexpected end"), true)).toEqual({ kind: "noAnswer" });
    expect(reasonOfThrow(new TypeError("Failed to fetch"), false)).toEqual({ kind: "unreachable" });
  });
});

describe("postConfigField", () => {
  it.each([
    ["a refusal", busy, { kind: "busy", backup: null }],
    ["a refusal that is not JSON", async () => new Response("<html>", { status: 502 }), { kind: "other", detail: "HTTP 502" }],
    ["a dead server", throws(new TypeError("Failed to fetch")), { kind: "unreachable" }],
    ["a timeout", throws(requestTimeoutError(8000)), { kind: "noAnswer" }],
    ["a success it cannot read", async () => new Response("{", { status: 200 }), { kind: "noAnswer" }],
  ])("explains %s", async (_name, answer, expected) => {
    answers.push(answer);
    expect(await postConfigField("usageGauge", true)).toEqual({ ok: false });
    expect(reason()).toEqual(expected);
  });

  it("drops the explanation once a later save is taken", async () => {
    answers.push(busy);
    await postConfigField("usageGauge", true);
    await postConfigField("usageGauge", true);
    expect(reason()).toBeNull();
  });

  it("keeps it when the save that succeeds was sent before the failure", async () => {
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    answers.push(async () => {
      await held;
      return json(200, {})();
    }, busy);
    const first = postConfigField("showLoadAverage", true);
    await postConfigField("usageGauge", true);
    release();
    expect((await first).ok).toBe(true);
    expect(reason()).toMatchObject({ kind: "busy" });
  });

  it("tells the same failure twice in a row apart", async () => {
    answers.push(busy, busy);
    await postConfigField("usageGauge", true);
    const first = configSaveFailure.value?.at;
    await postConfigField("usageGauge", true);
    expect(configSaveFailure.value?.at).not.toBe(first);
    expect(configSaveMark()).toBe(configSaveFailure.value?.at);
  });
});

it("keeps why one toolbar pin was refused when the next, ticked right after, is saved", async () => {
  answers.push(busy, json(200, { toolbarPins: ["b"] }));
  const both = [promoteToolbarPin("a", true, ["a", "b"]), promoteToolbarPin("b", true, ["a", "b"])];
  expect(await Promise.all(both)).toEqual([false, true]);
  expect(reason()).toMatchObject({ kind: "busy" });
});

it("neither explains nor clears for the clone remembered outside Settings", async () => {
  answers.push(busy);
  expect(await useAppConfig().saveRepoDir("o/r", "/w")).toBe(false);
  expect(reason()).toBeNull();
  answers.push(busy);
  await postConfigField("usageGauge", true);
  expect(await useAppConfig().saveRepoDir("o/r", "/w")).toBe(true);
  expect(reason()).toMatchObject({ kind: "busy" });
});
