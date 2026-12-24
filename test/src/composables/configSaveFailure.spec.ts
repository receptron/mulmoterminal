// #4260. Why a config save failed, and how long the explanation stays.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { effectScope, shallowRef } from "vue";
import { flushPromises } from "@vue/test-utils";
import { noteConfigAdopted } from "../../../src/composables/configAdopted";
import { useSavedListMirror } from "../../../src/composables/useSavedListMirror";
import { configSaveFailure, forgetConfigSaveFailure, reasonOfRefusal, reasonOfThrow } from "../../../src/composables/configSaveFailure";
import { postConfigField } from "../../../src/composables/postConfigField";
import { promoteToolbarPin } from "../../../src/composables/toolbarPins";
import { createWholeListSaver, wholeListSavesWentWell } from "../../../src/composables/wholeListSaver";
import { useAppConfig } from "../../../src/composables/useAppConfig";
import { requestTimeoutError } from "../../../src/utils/requestTimeout";
import { CONFIG_SAVE_REFUSAL_STATUS } from "../../../common/configSaveRefusal";

const answers: (() => Promise<Response>)[] = [];
const json = (status: number, body: unknown) => async () => new Response(JSON.stringify(body), { status });
const throws = (err: unknown) => async () => {
  throw err;
};
const stalled = (status: number) => {
  const res = new Response("", { status });
  res.json = async () => {
    throw requestTimeoutError(8000);
  };
  return res;
};
const busy = json(503, { error: "x", code: "busy" });

beforeEach(() => {
  forgetConfigSaveFailure();
  answers.length = 0;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => (answers.shift() ?? json(200, JSON.parse(String(init?.body))))()),
  );
});
afterEach(() => vi.unstubAllGlobals());

const reason = () => configSaveFailure.value?.reason ?? null;

describe("reasonOfRefusal", () => {
  it.each(Object.entries(CONFIG_SAVE_REFUSAL_STATUS))("takes the server's word %s, with its own status only", (code, status) => {
    expect(reasonOfRefusal(status, { error: "x", code })).toEqual({ kind: code, backup: null });
    expect(reasonOfRefusal(504, { error: "x", code })).toEqual({ kind: "unclear", status: 504 });
    expect(reasonOfRefusal(status, { code, backup: "config.json.bak" })).toEqual({ kind: code, backup: "config.json.bak" });
  });

  it.each([
    [{ error: "prRepos must be an array" }, "prRepos must be an array"],
    [{ error: "x", code: "toString" }, "x"],
  ])("passes on what else it said: %j", (body, detail) => {
    expect(reasonOfRefusal(400, body)).toEqual({ kind: "rejected", detail });
  });

  it.each([[{ error: "", code: 3 }], [{ error: { a: 1 } }], [null], ["text"], [[]], [{ error: "upstream timeout" }]])(
    "claims nothing about an answer that is not the server's: %j",
    (body) => {
      expect(reasonOfRefusal(502, body)).toEqual({ kind: "unclear", status: 502 });
    },
  );
});

it("does not repeat the advice of an older server to remove a file it kept no copy of", () => {
  expect(reasonOfRefusal(409, { error: "config.json is unreadable and was NOT overwritten. Fix or remove it, then retry." })).toEqual({
    kind: "unclear",
    status: 409,
  });
});

describe("reasonOfThrow", () => {
  it("does not claim the setting was not saved when no answer came", () => {
    expect(reasonOfThrow(requestTimeoutError(8000), null)).toEqual({ kind: "noAnswer" });
    expect(reasonOfThrow(requestTimeoutError(8000), 200)).toEqual({ kind: "noAnswer" });
    expect(reasonOfThrow(new SyntaxError("Unexpected end"), 200)).toEqual({ kind: "unclear", status: 200 });
    expect(reasonOfThrow(new TypeError("Failed to fetch"), null)).toEqual({ kind: "unreachable" });
  });
});

describe("postConfigField", () => {
  it.each([
    ["a refusal", busy, { kind: "busy", backup: null }, false],
    ["a rejected value", json(400, { error: "x" }), { kind: "rejected", detail: "x" }, false],
    ["a refusal that is not JSON", async () => new Response("<html>", { status: 502 }), { kind: "unclear", status: 502 }, true],
    ["a dead server", throws(new TypeError("Failed to fetch")), { kind: "unreachable" }, true],
    ["a timeout", throws(requestTimeoutError(8000)), { kind: "noAnswer" }, true],
    ["a refusal whose body never came", async () => stalled(503), { kind: "noAnswer" }, true],
    ["a success whose body never came", async () => stalled(200), { kind: "noAnswer" }, true],
    ["a success that is not the config", json(200, null), { kind: "unclear", status: 200 }, true],
    ["a success without the field", json(200, { other: true }), { kind: "unclear", status: 200 }, true],
    ["a success it cannot read", async () => new Response("{", { status: 200 }), { kind: "unclear", status: 200 }, true],
  ])("explains %s, and says whether it may be saved all the same", async (_name, answer, expected, mayBeSaved) => {
    answers.push(answer);
    expect(await postConfigField("usageGauge", true)).toEqual({ ok: false, mayBeSaved });
    expect(reason()).toEqual(expected);
  });

  it("drops the explanation when a later single value is saved, even as the server adjusted it", async () => {
    answers.push(busy, json(200, { cockpitLines: 9 }));
    await postConfigField("pushEnabled", true);
    await postConfigField("cockpitLines", 99);
    expect(reason()).toBeNull();
  });

  it("takes an explicit null as the saved value", async () => {
    answers.push(json(200, { soundFile: null }));
    expect(await postConfigField("soundFile", null)).toEqual({ ok: true, value: null });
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
      return json(200, { showLoadAverage: true })();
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
  });
});

it("keeps why one toolbar pin was refused when the next, ticked right after, is saved", async () => {
  answers.push(busy, json(200, { toolbarPins: ["b"] }));
  const both = [promoteToolbarPin("a", true, ["a", "b"]), promoteToolbarPin("b", true, ["a", "b"])];
  expect(await Promise.all(both)).toEqual([false, true]);
  expect(reason()).toMatchObject({ kind: "busy" });
});

it("neither explains nor clears for the clone remembered outside Settings", async () => {
  noteConfigAdopted();
  answers.push(busy);
  expect(await useAppConfig().saveRepoDir("o/r", "/w")).toBe(false);
  expect(reason()).toBeNull();
  answers.push(busy);
  await postConfigField("usageGauge", true);
  expect(await useAppConfig().saveRepoDir("o/r", "/w")).toBe(true);
  expect(reason()).toMatchObject({ kind: "busy" });
});

describe("a whole list queued behind another save of it", () => {
  const queued = async (first: () => Promise<Response>, between?: () => Promise<Response>) => {
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    answers.push(async () => {
      await held;
      return first();
    });
    const { saveSoundKinds } = useAppConfig();
    const both = [saveSoundKinds(["finished"]), saveSoundKinds([])];
    await new Promise((resolve) => setTimeout(resolve, 0));
    if (between) {
      answers.push(between);
      await postConfigField("pushEnabled", true);
    }
    release();
    return Promise.all(both);
  };

  it("leaves why another setting was refused in between", async () => {
    expect(await queued(json(200, { soundKinds: [] }), busy)).toEqual([true, true]);
    expect(configSaveFailure.value).toMatchObject({ reason: { kind: "busy" } });
  });

  it("settles the refusal of the edit it carries", async () => {
    expect(await queued(busy)).toEqual([false, true]);
    expect(reason()).toBeNull();
  });
});

describe("two edits of a settings list made before either answer", () => {
  const { savePrRepos, editedPrRepos, prRepos } = useAppConfig();
  const openMirror = () => {
    const scope = effectScope();
    const mirror = scope.run(() =>
      useSavedListMirror(
        () => editedPrRepos.value,
        (next) => void savePrRepos(next),
      ),
    );
    if (!mirror) throw new Error("the scope did not run");
    return { items: mirror.items, add: (repo: string) => mirror.replace([...mirror.items.value, repo]), close: () => scope.stop() };
  };
  const kept = (...repos: string[]) => json(200, { prRepos: repos });
  const sentLists = () => vi.mocked(fetch).mock.calls.map(([, init]) => JSON.parse(String(init?.body)).prRepos);

  beforeEach(() => {
    prRepos.value = [];
  });

  it("settles the refused one when the other holds it too", async () => {
    answers.push(busy, kept("o/a", "o/b"));
    const { items, add } = openMirror();
    add("o/a");
    add("o/b");
    await flushPromises();
    expect(sentLists()).toEqual([["o/a"], ["o/a", "o/b"]]);
    expect(items.value).toEqual(["o/a", "o/b"]);
    expect(reason()).toBeNull();
  });

  it("explains the later one when only the earlier is saved, and shows what is saved", async () => {
    answers.push(kept("o/a"), busy);
    const { items, add } = openMirror();
    add("o/a");
    add("o/b");
    await flushPromises();
    expect(items.value).toEqual(["o/a"]);
    expect(reason()).toMatchObject({ kind: "busy" });
  });

  it("keeps one whose answer never came, for the next to be built on", async () => {
    answers.push(async () => stalled(200), kept("o/a", "o/b"));
    const { items, add } = openMirror();
    add("o/a");
    await flushPromises();
    expect(items.value).toEqual(["o/a"]);
    expect(reason()).toMatchObject({ kind: "noAnswer" });
    add("o/b");
    await flushPromises();
    expect(sentLists()).toEqual([["o/a"], ["o/a", "o/b"]]);
    expect(reason()).toBeNull();
  });

  it("explains the refused one when the server dropped it from the other", async () => {
    answers.push(busy, kept("o/b"));
    const { add } = openMirror();
    add("o/a");
    add("o/b");
    await flushPromises();
    expect(reason()).toMatchObject({ kind: "busy" });
  });

  it("goes on from the edit under way when Settings is reopened", async () => {
    answers.push(busy, kept("o/a", "o/b"));
    const before = openMirror();
    before.add("o/a");
    before.close();
    openMirror().add("o/b");
    await flushPromises();
    expect(sentLists()).toEqual([["o/a"], ["o/a", "o/b"]]);
    expect(reason()).toBeNull();
  });
});

describe("failures of two lists at once", () => {
  const { savePrRepos, saveGitlabHosts } = useAppConfig();

  it("goes back to the first when only the second is settled, and counts it as failed", async () => {
    answers.push(busy, json(503, { error: "x", code: "notWritten" }), json(200, { gitlabHosts: ["a.example", "b.example"] }));
    void savePrRepos(["o/a"]);
    void saveGitlabHosts(["a.example"]);
    void saveGitlabHosts(["a.example", "b.example"]);
    expect(await wholeListSavesWentWell()).toBe(false);
    expect(reason()).toMatchObject({ kind: "busy" });
    expect(await wholeListSavesWentWell()).toBe(true);
  });
});

describe("an edit made before the first config read", () => {
  const strings = (echo: unknown): string[] => (Array.isArray(echo) ? echo.map(String) : []);

  it("is not settled by one made after it, which lacks it", async () => {
    const { save, edited, startRead } = createWholeListSaver<string[]>("prRepos", shallowRef<string[]>([]), strings);
    answers.push(busy);
    const adopt = startRead();
    void save(["o/a"]);
    adopt(["o/x"]);
    void save([...edited.value, "o/b"]);
    expect(await wholeListSavesWentWell()).toBe(false);
    expect(edited.value).toEqual(["o/x", "o/b"]);
    expect(reason()).toMatchObject({ kind: "busy" });
  });
});
