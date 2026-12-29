import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { effectScope, nextTick, ref, type EffectScope } from "vue";
import { flushPromises } from "@vue/test-utils";
import { DIR_PROJECT_TTL_MS } from "../../../common/dirProject";
import { useDirProjects } from "../../../src/composables/useDirProjects";

const APP = { key: "acme/app", name: "Acme/App" };
const OTHER = { key: "acme/other", name: "Acme/other" };
const fetched = vi.fn<(url: string) => Promise<Response>>();
const answer = (body: unknown, ok = true) => fetched.mockImplementation(async () => new Response(JSON.stringify(body), { status: ok ? 200 : 404 }));

let scope: EffectScope | null = null;
/** The directories cells are in, and the projects of them. */
const inGrid = (...dirs: string[]) => {
  const inUse = ref<ReadonlySet<string>>(new Set(dirs));
  scope = effectScope();
  const projects = scope.run(() => useDirProjects(() => inUse.value));
  if (!projects) throw new Error("the scope did not run");
  const moveTo = async (...next: string[]) => {
    inUse.value = new Set(next);
    await nextTick();
  };
  return { projects, moveTo };
};

beforeEach(() => vi.stubGlobal("fetch", fetched));
afterEach(() => {
  vi.useRealTimers();
  scope?.stop();
  vi.unstubAllGlobals();
  fetched.mockReset();
});

describe("useDirProjects (#4387)", () => {
  it("asks once per directory, and answers nothing until the server has", async () => {
    answer(APP);
    const { projects } = inGrid("/a b");
    projects.refresh();
    projects.refresh();
    expect(projects.of("/a b")).toBeUndefined();
    await flushPromises();
    projects.refresh();
    expect(projects.of("/a b")).toEqual(APP);
    expect(fetched.mock.calls.map(([url]) => url)).toEqual(["/api/dir-project?cwd=%2Fa%20b"]);
  });

  it.each<[string, () => void]>([
    ["refuses", () => answer({ error: "gone" }, false)],
    ["answers something else", () => answer({ key: 1 })],
    ["cannot be reached", () => fetched.mockRejectedValue(new Error("offline"))],
  ])("takes the directory for its own project while the server %s, and asks again", async (_name, fail) => {
    fail();
    const { projects } = inGrid("/a");
    projects.refresh();
    await flushPromises();
    expect(projects.of("/a")).toEqual({ key: "/a", name: "/a" });
    answer(APP);
    projects.refresh();
    await flushPromises();
    expect(projects.of("/a")).toEqual(APP);
  });

  it("forgets a directory no cell is in, though nobody refreshes, and asks again when one is back", async () => {
    answer(APP);
    const { projects, moveTo } = inGrid("/a");
    projects.refresh();
    await flushPromises();
    await moveTo();
    await moveTo("/a");
    expect(projects.of("/a")).toBeUndefined();
    answer(OTHER);
    projects.refresh();
    await flushPromises();
    expect(projects.of("/a")).toEqual(OTHER);
  });

  it("drops an answer from before a directory left, and keeps to the one it asked for since", async () => {
    const answers: ((body: unknown) => void)[] = [];
    fetched.mockImplementation(() => new Promise((resolve) => answers.push((body) => resolve(new Response(JSON.stringify(body))))));
    const { projects, moveTo } = inGrid("/a");
    projects.refresh();
    await moveTo();
    await moveTo("/a");
    projects.refresh();
    expect(answers).toHaveLength(2);
    answers[0]?.(APP);
    await flushPromises();
    expect(projects.of("/a")).toBeUndefined();
    projects.refresh();
    expect(answers).toHaveLength(2);
    answers[1]?.(OTHER);
    await flushPromises();
    expect(projects.of("/a")).toEqual(OTHER);
  });

  it("asks again once an answer is ten minutes old, and shows it until a newer one comes", async () => {
    vi.useFakeTimers({ toFake: ["performance"] });
    answer(APP);
    const { projects } = inGrid("/a");
    projects.refresh();
    await flushPromises();
    answer({ error: "busy" }, false);
    vi.advanceTimersByTime(DIR_PROJECT_TTL_MS - 1);
    projects.refresh();
    expect(fetched).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1);
    projects.refresh();
    expect(projects.of("/a")).toEqual(APP);
    await flushPromises();
    expect(projects.of("/a")).toEqual(APP);
    answer(OTHER);
    projects.refresh();
    await flushPromises();
    expect(projects.of("/a")).toEqual(OTHER);
    expect(fetched).toHaveBeenCalledTimes(3);
  });
});
