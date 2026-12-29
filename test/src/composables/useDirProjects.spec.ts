import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises } from "@vue/test-utils";
import { useDirProjects } from "../../../src/composables/useDirProjects";

const APP = { key: "acme/app", name: "Acme/App" };
const fetched = vi.fn<(url: string) => Promise<Response>>();
const answer = (body: unknown, ok = true) => fetched.mockImplementation(async () => new Response(JSON.stringify(body), { status: ok ? 200 : 404 }));

beforeEach(() => vi.stubGlobal("fetch", fetched));
afterEach(() => {
  vi.unstubAllGlobals();
  fetched.mockReset();
});

describe("useDirProjects (#4387)", () => {
  it("asks once per directory, and answers nothing until the server has", async () => {
    answer(APP);
    const projects = useDirProjects();
    projects.refresh(new Set(["/a b"]));
    projects.refresh(new Set(["/a b"]));
    expect(projects.of("/a b")).toBeUndefined();
    await flushPromises();
    projects.refresh(new Set(["/a b"]));
    expect(projects.of("/a b")).toEqual(APP);
    expect(fetched.mock.calls.map(([url]) => url)).toEqual(["/api/dir-project?cwd=%2Fa%20b"]);
  });

  it.each<[string, () => void]>([
    ["refuses", () => answer({ error: "gone" }, false)],
    ["answers something else", () => answer({ key: 1 })],
    ["cannot be reached", () => fetched.mockRejectedValue(new Error("offline"))],
  ])("takes the directory for its own project while the server %s, and asks again", async (_name, fail) => {
    fail();
    const projects = useDirProjects();
    projects.refresh(new Set(["/a"]));
    await flushPromises();
    expect(projects.of("/a")).toEqual({ key: "/a", name: "/a" });
    answer(APP);
    projects.refresh(new Set(["/a"]));
    await flushPromises();
    expect(projects.of("/a")).toEqual(APP);
  });

  it("forgets a directory no cell is in, an answer still on its way included", async () => {
    answer(APP);
    const projects = useDirProjects();
    projects.refresh(new Set(["/a"]));
    projects.refresh(new Set());
    await flushPromises();
    expect(projects.of("/a")).toBeUndefined();
    projects.refresh(new Set(["/a"]));
    await flushPromises();
    expect(projects.of("/a")).toEqual(APP);
    projects.refresh(new Set());
    expect(projects.of("/a")).toBeUndefined();
  });
});
