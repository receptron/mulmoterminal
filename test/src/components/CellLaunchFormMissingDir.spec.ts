// A start in a folder that does not exist (#4354): asked about, remembered, or done as the setting says.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { mount, flushPromises } from "@vue/test-utils";
import { DIR_SUGGEST_ROUTE } from "../../../common/dirSuggest";
import { CREATE_DIR_ROUTE } from "../../../common/missingDir";
import { missingDirMode, saveMissingDirMode, setMissingDirMode } from "../../../src/composables/missingDirMode";
import { SAFARI_IME_RACE_WINDOW_MS } from "../../../src/composables/useImeAwareEnter";
import { resetImeComposition } from "../../../src/composables/imeComposition";
import { holdClock } from "../../support/heldClock";
import CellLaunchForm from "../../../src/components/CellLaunchForm.vue";

const NEW_DIR = "/srv/new";
const existing = new Set<string>();
const sent: { route: string; body: unknown }[] = [];
let lookGate: Promise<void> | null;
let createAnswer: () => Promise<{ ok: boolean; status: number; body: unknown }>;

beforeEach(() => {
  existing.clear();
  existing.add("/repo");
  sent.length = 0;
  lookGate = null;
  createAnswer = async () => ({ ok: true, status: 200, body: { cwd: NEW_DIR } });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: { method?: string; body?: string }) => {
      const { pathname, searchParams } = new URL(String(url), "http://localhost");
      const body: unknown = init?.body ? JSON.parse(init.body) : null;
      if (init?.method === "POST") sent.push({ route: pathname, body });
      if (pathname === DIR_SUGGEST_ROUTE && lookGate) await lookGate;
      if (pathname === DIR_SUGGEST_ROUTE) return { ok: true, json: async () => ({ exists: existing.has(searchParams.get("path") ?? ""), suggestions: [] }) };
      if (pathname === "/api/config") return { ok: true, status: 200, json: async () => body };
      if (pathname === "/api/worktrees") return { ok: true, json: async () => ({ isGit: true, base: "main", worktrees: [] }) };
      if (pathname !== CREATE_DIR_ROUTE) return { ok: true, json: async () => ({}) };
      const answer = await createAnswer();
      return { ok: answer.ok, status: answer.status, json: async () => answer.body };
    }),
  );
});

afterEach(() => {
  resetImeComposition();
  setMissingDirMode(undefined);
  vi.unstubAllGlobals();
  document.body.innerHTML = "";
});

const mountForm = async (props: Record<string, unknown> = {}) => {
  const w = mount(CellLaunchForm, {
    props: {
      dir: NEW_DIR,
      agent: "claude",
      choice: null,
      defaultCwd: "/home/me/ws",
      presets: [],
      openSessionIds: [],
      launchers: [{ label: "Dev", command: "yarn dev" }],
      ...props,
    },
    global: { stubs: { ModelPicker: true } },
    attachTo: document.body,
  });
  await flushPromises();
  return w;
};
type Form = Awaited<ReturnType<typeof mountForm>>;

const by = (w: Form, id: string) => w.find(`[data-testid="${id}"]`);
const press = async (w: Form, id: string) => {
  await by(w, id).trigger("click");
  await flushPromises();
};
const started = (w: Form) => w.emitted("start")?.map(([dir]) => dir);
const created = () => sent.filter(({ route }) => route === CREATE_DIR_ROUTE).map(({ body }) => body);
const saved = () => sent.filter(({ route }) => route === "/api/config").map(({ body }) => body);

describe("a start in a folder that does not exist, by default", () => {
  it("asks, with the keyboard on the first answer, and makes nothing yet", async () => {
    const w = await mountForm();
    await press(w, "cell-dir-go");
    expect(by(w, "missing-dir").text()).toContain(NEW_DIR);
    expect(document.activeElement).toBe(by(w, "missing-dir-create").element);
    expect(created()).toEqual([]);
    expect(started(w)).toBeUndefined();
  });

  it.each([
    ["missing-dir-create", false],
    ["missing-dir-create-git", true],
  ])("%s makes the folder and starts in it, without remembering", async (button, gitInit) => {
    const w = await mountForm();
    await press(w, "cell-dir-go");
    await press(w, button);
    expect(created()).toEqual([{ path: NEW_DIR, gitInit }]);
    expect(started(w)).toEqual([NEW_DIR]);
    expect(saved()).toEqual([]);
  });

  it("cancel makes nothing, and gives the keyboard back to the field", async () => {
    const w = await mountForm();
    await press(w, "cell-dir-go");
    await press(w, "missing-dir-refuse");
    expect(by(w, "missing-dir").exists()).toBe(false);
    expect(document.activeElement).toBe(by(w, "cell-dir-input").element);
    expect([created(), started(w), saved()]).toEqual([[], undefined, []]);
  });

  it("Escape cancels without remembering or closing the panel behind it", async () => {
    const onWindow = vi.fn();
    window.addEventListener("keydown", onWindow);
    const w = await mountForm();
    await press(w, "cell-dir-go");
    await by(w, "missing-dir-remember").setValue(true);
    await by(w, "missing-dir").trigger("keydown", { key: "Escape" });
    await flushPromises();
    window.removeEventListener("keydown", onWindow);
    expect(by(w, "missing-dir").exists()).toBe(false);
    expect(onWindow).not.toHaveBeenCalled();
    expect(saved()).toEqual([]);
  });

  it("does not take the Enter still held down from the start as an answer", async () => {
    const w = await mountForm();
    await press(w, "cell-dir-go");
    const held = new KeyboardEvent("keydown", { key: "Enter", repeat: true, bubbles: true, cancelable: true });
    by(w, "missing-dir-create").element.dispatchEvent(held);
    expect(held.defaultPrevented).toBe(true);
    const fresh = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true });
    by(w, "missing-dir-create").element.dispatchEvent(fresh);
    expect(fresh.defaultPrevented).toBe(false);
  });

  // A browser clicks the button that has the focus by the time an Enter's own default runs.
  it("keeps the Enter of the field from reaching the answer it opens", async () => {
    const w = await mountForm();
    const enter = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true });
    by(w, "cell-dir-input").element.dispatchEvent(enter);
    await flushPromises();
    expect(by(w, "missing-dir").exists()).toBe(true);
    expect(enter.defaultPrevented).toBe(true);
  });

  it("drops the question when the field changes", async () => {
    const w = await mountForm();
    await press(w, "cell-dir-go");
    await w.setProps({ dir: "/repo" });
    expect(by(w, "missing-dir").exists()).toBe(false);
  });

  it("starts nothing when the field changed while the folder was being made", async () => {
    let release = () => {};
    createAnswer = () => new Promise((resolve) => (release = () => resolve({ ok: true, status: 200, body: {} })));
    const w = await mountForm();
    await press(w, "cell-dir-go");
    await press(w, "missing-dir-create");
    await w.setProps({ dir: "/repo" });
    release();
    await flushPromises();
    expect(started(w)).toBeUndefined();
  });

  it("makes the folder once however often the answer is pressed", async () => {
    let release = () => {};
    createAnswer = () => new Promise((resolve) => (release = () => resolve({ ok: true, status: 200, body: {} })));
    const w = await mountForm();
    await press(w, "cell-dir-go");
    await press(w, "missing-dir-create");
    await press(w, "missing-dir-create-git");
    await press(w, "cell-dir-go");
    release();
    await flushPromises();
    expect(created()).toHaveLength(1);
    expect(started(w)).toEqual([NEW_DIR]);
  });

  it("asks for a launch command too, and runs it once the folder is there", async () => {
    const w = await mountForm();
    const chip = w.findAll("button").find((button) => button.text().includes("Dev"));
    await chip?.trigger("click");
    await flushPromises();
    expect(w.emitted("launch")).toBeUndefined();
    await press(w, "missing-dir-create");
    expect(w.emitted("launch")?.map(([pick]) => pick)).toEqual([{ launcher: { index: 0, label: "Dev" }, cwd: NEW_DIR }]);
    expect(w.emitted("launch")?.[0]?.[1]).toHaveProperty("shown");
  });

  it("asks nothing about a folder that exists", async () => {
    const w = await mountForm({ dir: "/repo" });
    await press(w, "cell-dir-go");
    expect(by(w, "missing-dir").exists()).toBe(false);
    expect(started(w)).toEqual(["/repo"]);
  });
});

describe("what changed while the folder was looked for", () => {
  const holdLook = () => {
    let release = () => {};
    lookGate = new Promise((resolve) => (release = () => resolve()));
    return async () => {
      release();
      await flushPromises();
    };
  };

  it("makes nothing once the form is gone", async () => {
    setMissingDirMode("create");
    const w = await mountForm();
    const release = holdLook();
    await press(w, "cell-dir-go");
    w.unmount();
    await release();
    expect(created()).toEqual([]);
  });

  it("makes nothing once the field was changed, even back to the same text", async () => {
    setMissingDirMode("create");
    const w = await mountForm();
    const release = holdLook();
    await press(w, "cell-dir-go");
    await w.setProps({ dir: "/repo" });
    await w.setProps({ dir: NEW_DIR });
    await release();
    expect(created()).toEqual([]);
    expect(started(w)).toBeUndefined();
  });

  it("asks without taking the keyboard from where the user went", async () => {
    const elsewhere = document.body.appendChild(document.createElement("textarea"));
    const w = await mountForm();
    const release = holdLook();
    await press(w, "cell-dir-go");
    elsewhere.focus();
    await release();
    expect(by(w, "missing-dir").exists()).toBe(true);
    expect(document.activeElement).toBe(elsewhere);
  });
});

it("does not call the folder missing once it was made, when nothing could be opened for it", async () => {
  createAnswer = async () => {
    existing.add(NEW_DIR);
    return { ok: true, status: 200, body: { cwd: NEW_DIR } };
  };
  const w = await mountForm();
  await press(w, "cell-dir-go");
  await press(w, "missing-dir-create");
  expect(by(w, "cell-dir-missing").exists()).toBe(false);
  await press(w, "cell-dir-go");
  expect(created()).toHaveLength(1);
});

describe("an answer given in Settings meanwhile", () => {
  it("is not undone by the remembered one of a folder still being made", async () => {
    let release = () => {};
    createAnswer = () => new Promise((resolve) => (release = () => resolve({ ok: true, status: 200, body: {} })));
    const w = await mountForm();
    await press(w, "cell-dir-go");
    await by(w, "missing-dir-remember").setValue(true);
    await press(w, "missing-dir-create-git");
    w.unmount();
    setMissingDirMode("refuse");
    release();
    await flushPromises();
    expect(saved()).toEqual([]);
    expect(missingDirMode.value).toBe("refuse");
  });

  it("is not undone when it went back to asking either", async () => {
    let release = () => {};
    createAnswer = () => new Promise((resolve) => (release = () => resolve({ ok: true, status: 200, body: {} })));
    const w = await mountForm();
    await press(w, "cell-dir-go");
    await by(w, "missing-dir-remember").setValue(true);
    await press(w, "missing-dir-create");
    w.unmount();
    await saveMissingDirMode("refuse");
    await saveMissingDirMode("ask");
    release();
    await flushPromises();
    expect(saved()).toEqual([{ missingDir: "refuse" }, { missingDir: "ask" }]);
    expect(missingDirMode.value).toBe("ask");
  });

  it("takes away a question still open", async () => {
    const w = await mountForm();
    await press(w, "cell-dir-go");
    setMissingDirMode("refuse");
    await flushPromises();
    expect(by(w, "missing-dir").exists()).toBe(false);
  });
});

describe("remembering the answer", () => {
  it.each([
    ["missing-dir-create", "create"],
    ["missing-dir-create-git", "create-git"],
    ["missing-dir-refuse", "refuse"],
  ])("%s is saved as %s", async (button, mode) => {
    const w = await mountForm();
    await press(w, "cell-dir-go");
    await by(w, "missing-dir-remember").setValue(true);
    await press(w, button);
    expect(saved()).toEqual([{ missingDir: mode }]);
    expect(missingDirMode.value).toBe(mode);
  });

  it("is not saved when the folder could not be made", async () => {
    createAnswer = async () => ({ ok: false, status: 500, body: { reason: "mkdir", detail: "EACCES" } });
    const w = await mountForm();
    await press(w, "cell-dir-go");
    await by(w, "missing-dir-remember").setValue(true);
    await press(w, "missing-dir-create");
    expect(saved()).toEqual([]);
    expect(by(w, "missing-dir-problem").text()).toContain("EACCES");
    expect(started(w)).toBeUndefined();
  });
});

describe("a remembered answer", () => {
  it.each([
    ["create", false],
    ["create-git", true],
  ])("%s makes the folder and starts without asking", async (mode, gitInit) => {
    setMissingDirMode(mode);
    const w = await mountForm();
    await press(w, "cell-dir-go");
    expect(by(w, "missing-dir").exists()).toBe(false);
    expect(created()).toEqual([{ path: NEW_DIR, gitInit }]);
    expect(started(w)).toEqual([NEW_DIR]);
  });

  // Safari ends the composition first, so the Enter that accepted the candidate looks like any other.
  it.each([
    ["cell-dir-input", CREATE_DIR_ROUTE],
    ["wt-task", "/api/worktrees/create"],
  ])("does not take the Enter that accepts an IME candidate in %s as a start", async (field, route) => {
    const clock = holdClock();
    setMissingDirMode("create-git");
    const w = await mountForm(field === "wt-task" ? { dir: "/repo" } : {});
    if (field === "wt-task") await by(w, field).setValue("fix");
    const requests = () => sent.filter((request) => request.route === route);
    window.dispatchEvent(new Event("compositionstart"));
    window.dispatchEvent(new Event("compositionend"));
    await by(w, field).trigger("keydown", { key: "Enter" });
    await flushPromises();
    expect(requests()).toEqual([]);
    clock.advance(SAFARI_IME_RACE_WINDOW_MS);
    await by(w, field).trigger("keydown", { key: "Enter" });
    await flushPromises();
    expect(requests()).toHaveLength(1);
  });

  it("refuse makes nothing and says the folder is missing", async () => {
    setMissingDirMode("refuse");
    const w = await mountForm();
    await press(w, "cell-dir-go");
    expect([created(), started(w)]).toEqual([[], undefined]);
    expect(by(w, "cell-dir-missing").exists()).toBe(true);
    expect(by(w, "cell-dir-go").attributes("disabled")).toBeDefined();
  });

  it("opens the folder on the next start when only git init failed", async () => {
    setMissingDirMode("create-git");
    createAnswer = async () => {
      existing.add(NEW_DIR);
      return { ok: false, status: 500, body: { reason: "git-init", detail: "no git" } };
    };
    const w = await mountForm();
    await press(w, "cell-dir-go");
    expect(by(w, "missing-dir-problem").text()).toContain("no git");
    expect(by(w, "cell-dir-missing").exists()).toBe(false);
    // An Enter still held from the first start is not another one.
    const field = by(w, "cell-dir-input");
    field.element.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", repeat: true, bubbles: true, cancelable: true }));
    await flushPromises();
    expect(started(w)).toBeUndefined();
    await field.trigger("keydown", { key: "Enter" });
    await flushPromises();
    expect(created()).toHaveLength(1);
    expect(started(w)).toEqual([NEW_DIR]);
  });

  it("says so when the server could not be reached", async () => {
    setMissingDirMode("create");
    createAnswer = async () => {
      throw new Error("offline");
    };
    const w = await mountForm();
    await press(w, "cell-dir-go");
    expect(by(w, "missing-dir-problem").text()).toContain("offline");
    expect(started(w)).toBeUndefined();
  });
});
